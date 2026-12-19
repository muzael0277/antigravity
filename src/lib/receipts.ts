import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { nextReceiptNumber, type ReceiptSnapshot } from '@/lib/receipt-core';

type Cashier = { id: string; fullName: string | null } | null;

/**
 * Chek raqami markaz ichida ketma-ket (max + 1). Bir vaqtda ikki kassir to'lov qabul qilsa yoki
 * to'lov va qaytarish chekini birga yozsa, raqam to'qnashmasligi uchun "tekshir + raqam ber + yoz"
 * bitta tranzaksiyada, markaz bo'yicha tranzaksiya qulfi ostida bajariladi. (center_id, number) unikal
 * kaliti ikkinchi himoya: qulfdan tashqari yozuvchi to'qnashsa, qayta uriniladi.
 */
async function createLocked<T>(
  centerId: string,
  find: (tx: Prisma.TransactionClient) => Promise<T | null>,
  create: (tx: Prisma.TransactionClient, number: number) => Promise<T>
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`receipt:${centerId}`}, 0))`;
        const found = await find(tx);
        if (found) return found;
        const max = await tx.receipt.aggregate({ where: { centerId }, _max: { number: true } });
        return create(tx, nextReceiptNumber(max._max.number));
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 4) continue;
      throw e;
    }
  }
}

/**
 * To'lov uchun chekni bazaga yozadi (bor bo'lsa, borini qaytaradi).
 * Bo'lingan to'lovda (bir nechta usul) bitta umumiy chek yoziladi: u birinchi qatorga ulanadi,
 * qaysi qator berilsa ham shu chek qaytariladi.
 */
export async function ensureReceipt(paymentId: string, centerId: string, cashier: Cashier) {
  const first = await prisma.payment.findFirst({
    where: { id: paymentId, centerId },
    select: { id: true, batchId: true },
  });
  if (!first) return null;

  const rows = await prisma.payment.findMany({
    where: first.batchId ? { centerId, batchId: first.batchId } : { id: first.id, centerId },
    orderBy: [{ batchSeq: 'asc' }, { id: 'asc' }],
    include: {
      student: { select: { fullName: true, phone: true } },
      branch: { select: { name: true } },
      center: { select: { name: true, phone: true, address: true } },
      group: { select: { name: true } },
    },
  });
  const head = rows[0];
  if (!head) return null;

  const existing = await prisma.receipt.findUnique({ where: { paymentId: head.id } });
  if (existing) return existing.centerId === centerId ? existing : null;

  const data: ReceiptSnapshot = {
    kind: 'PAYMENT',
    centerName: head.center.name,
    centerPhone: head.center.phone,
    centerAddress: head.center.address,
    branchName: head.branch?.name ?? null,
    studentName: head.student.fullName,
    studentPhone: head.student.phone,
    amount: rows.reduce((s, r) => s + r.amount, 0),
    discount: rows.reduce((s, r) => s + r.discount, 0),
    method: head.method,
    methodLabel: head.methodLabel,
    purpose: head.purpose,
    forMonth: head.forMonth,
    paidAt: head.paidAt.toISOString(),
    cashierName: cashier?.fullName ?? null,
    notes: head.notes,
    lines: rows.map((r) => ({
      amount: r.amount,
      method: r.method,
      methodLabel: r.methodLabel,
      purpose: r.purpose,
      groupName: r.group?.name ?? null,
    })),
  };

  return createLocked(
    centerId,
    (tx) => tx.receipt.findUnique({ where: { paymentId: head.id } }),
    (tx, number) =>
      tx.receipt.create({
        data: {
          centerId,
          paymentId: head.id,
          number,
          cashierId: cashier?.id ?? null,
          data: data as unknown as Prisma.InputJsonValue,
        },
      })
  );
}

/**
 * Qaytarish uchun chek (bor bo'lsa, borini qaytaradi). Qaytarish cheki to'lov chekidan alohida,
 * lekin bitta raqamlar ketma-ketligida; unda asl to'lov va asl chek raqami ko'rsatiladi.
 */
export async function ensureRefundReceipt(refundId: string, centerId: string, cashier: Cashier) {
  const refund = await prisma.paymentRefund.findFirst({
    where: { id: refundId, centerId },
    include: {
      payment: {
        include: {
          student: { select: { fullName: true, phone: true } },
          branch: { select: { name: true } },
          center: { select: { name: true, phone: true, address: true } },
        },
      },
    },
  });
  if (!refund) return null;
  const existing = await prisma.receipt.findFirst({ where: { centerId, refundId } });
  if (existing) return existing;

  const p = refund.payment;
  // Asl to'lovning cheki: bo'lingan to'lovda chek birinchi qatorga ulangan
  const head = p.batchId
    ? await prisma.payment.findFirst({
        where: { centerId, batchId: p.batchId },
        orderBy: [{ batchSeq: 'asc' }, { id: 'asc' }],
        select: { id: true },
      })
    : { id: p.id };
  const original = head ? await prisma.receipt.findUnique({ where: { paymentId: head.id } }) : null;

  const data: ReceiptSnapshot = {
    kind: 'REFUND',
    centerName: p.center.name,
    centerPhone: p.center.phone,
    centerAddress: p.center.address,
    branchName: p.branch?.name ?? null,
    studentName: p.student.fullName,
    studentPhone: p.student.phone,
    amount: refund.amount,
    discount: 0,
    method: refund.method,
    methodLabel: refund.methodLabel,
    purpose: p.purpose,
    forMonth: p.forMonth,
    paidAt: refund.createdAt.toISOString(),
    cashierName: cashier?.fullName ?? null,
    notes: null,
    refund: {
      reason: refund.reason,
      originalNumber: original?.number ?? null,
      originalAmount: p.amount,
    },
  };

  return createLocked(
    centerId,
    (tx) => tx.receipt.findFirst({ where: { centerId, refundId } }),
    (tx, number) =>
      tx.receipt.create({
        data: {
          centerId,
          refundId,
          number,
          cashierId: cashier?.id ?? refund.createdById ?? null,
          data: data as unknown as Prisma.InputJsonValue,
        },
      })
  );
}

/** Chop etish uchun chek ma'lumoti (to'lovdagi qaytarish va bekor qilish holati bilan) */
export async function receiptForPrint(id: string, centerId: string) {
  const r = await prisma.receipt.findFirst({
    where: { id, centerId },
    include: { payment: { select: { batchId: true, refundedAmount: true, voidedAt: true } } },
  });
  if (!r) return null;

  let refundedAmount = r.payment?.refundedAmount ?? 0;
  if (r.payment?.batchId) {
    // Bo'lingan to'lov: qaytarilgan summa hamma qatorlar bo'yicha
    const sum = await prisma.payment.aggregate({
      where: { centerId, batchId: r.payment.batchId },
      _sum: { refundedAmount: true },
    });
    refundedAmount = sum._sum.refundedAmount ?? 0;
  }

  return {
    id: r.id,
    number: r.number,
    data: r.data as unknown as ReceiptSnapshot,
    printCount: r.printCount,
    refundedAmount,
    // Eski qattiq o'chirishda to'lov yozuvi yo'qoladi; qaytarish cheki esa hech qachon to'lovga ulanmaydi
    paymentDeleted: !r.paymentId && !r.refundId,
    voided: !!r.payment?.voidedAt,
    createdAt: r.createdAt.toISOString(),
  };
}
