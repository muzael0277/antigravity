import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { nextReceiptNumber, type ReceiptSnapshot } from '@/lib/receipt-core';

/**
 * To'lov uchun chekni bazaga yozadi (bor bo'lsa, borini qaytaradi).
 * Raqam markaz ichida ketma-ket; bir vaqtda ikki kassir to'lov qabul qilsa,
 * (center_id, number) unikal kaliti to'qnashuvni ushlaydi va qayta urinadi.
 */
export async function ensureReceipt(
  paymentId: string,
  centerId: string,
  cashier: { id: string; fullName: string | null } | null
) {
  const existing = await prisma.receipt.findUnique({ where: { paymentId } });
  if (existing) return existing.centerId === centerId ? existing : null;

  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, centerId },
    include: {
      student: { select: { fullName: true, phone: true } },
      branch: { select: { name: true } },
      center: { select: { name: true, phone: true, address: true } },
    },
  });
  if (!payment) return null;

  const data: ReceiptSnapshot = {
    centerName: payment.center.name,
    centerPhone: payment.center.phone,
    centerAddress: payment.center.address,
    branchName: payment.branch?.name ?? null,
    studentName: payment.student.fullName,
    studentPhone: payment.student.phone,
    amount: payment.amount,
    discount: payment.discount,
    method: payment.method,
    forMonth: payment.forMonth,
    paidAt: payment.paidAt.toISOString(),
    cashierName: cashier?.fullName ?? null,
    notes: payment.notes,
  };

  for (let attempt = 0; attempt < 5; attempt++) {
    const max = await prisma.receipt.aggregate({ where: { centerId }, _max: { number: true } });
    try {
      return await prisma.receipt.create({
        data: {
          centerId,
          paymentId,
          number: nextReceiptNumber(max._max.number),
          cashierId: cashier?.id ?? null,
          data: data as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Shu to'lovga boshqa so'rov chek yozib ulgurgan bo'lsa, o'shani qaytaramiz
        const again = await prisma.receipt.findUnique({ where: { paymentId } });
        if (again) return again;
        continue;
      }
      throw e;
    }
  }
  throw new Error("Chek raqamini ajratib bo'lmadi");
}

/** Chop etish uchun chek ma'lumoti (to'lovdagi qaytarish holati bilan) */
export async function receiptForPrint(id: string, centerId: string) {
  const r = await prisma.receipt.findFirst({
    where: { id, centerId },
    include: { payment: { select: { refundedAmount: true } } },
  });
  if (!r) return null;
  return {
    id: r.id,
    number: r.number,
    data: r.data as unknown as ReceiptSnapshot,
    printCount: r.printCount,
    refundedAmount: r.payment?.refundedAmount ?? 0,
    paymentDeleted: !r.paymentId,
    createdAt: r.createdAt.toISOString(),
  };
}
