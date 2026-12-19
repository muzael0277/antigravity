import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/billing-service';
import { cleanMethodLabel, isPaymentMethod, type PaymentMethodKey } from '@/lib/payment-methods';
import {
  DUPLICATE_WINDOW_MINUTES,
  checkRefund,
  checkVoid,
  duplicateWarningText,
  splitDiscount,
  type PaymentLine,
} from '@/lib/payment-rules';

/**
 * To'lov amallari: yaratish (bo'lingan to'lov bilan), qaytarish, bekor qilish, o'quvchi qidirish.
 *
 * Qoidalar (docs/EXXO_FINANCE_RULES.md):
 * - Hamma yozuv tranzaksiyada; takror yuborish kaliti (payment_request_keys) ikki marta saqlashni oldini oladi.
 * - Qaytarish alohida yozuv (payment_refunds); asl to'lov o'zgarmaydi va o'chirilmaydi. Yig'indi
 *   payments.refunded_amount da shartli UPDATE bilan yuritiladi, shuning uchun bir vaqtdagi ikki qaytarish
 *   to'lov summasidan oshib keta olmaydi.
 * - To'lov o'chirilmaydi: sabab bilan bekor qilinadi (voided_at); u kirim va balansga kirmaydi.
 * - Hamma so'rovda center_id tekshiriladi: mijozdan kelgan ID'larga ishonilmaydi.
 */

export class PaymentError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(message: string, status = 400, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const paymentInclude = {
  student: { select: { id: true, fullName: true, phone: true } },
  group: { select: { id: true, name: true } },
} satisfies Prisma.PaymentInclude;

export type PaymentWithStudent = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// ---------------------------------------------------------------------------
// Yaratish
// ---------------------------------------------------------------------------

export interface CreatePaymentParams {
  centerId: string;
  branchId: string | null;
  /** To'lovni kiritgan kassir */
  userId: string;
  studentId: string;
  /** YYYY-MM */
  forMonth: string;
  /** normalizeLines() dan o'tgan qatorlar */
  lines: PaymentLine[];
  discount: number;
  /** discountReasonFor() dan o'tgan sabab (chegirma bo'lmasa null) */
  discountReason: string | null;
  notes: string | null;
  /** normalizeIdempotencyKey() dan o'tgan kalit */
  idempotencyKey: string | null;
  /** Xuddi shunday to'lov yaqinda kiritilgan bo'lsa ham saqlash (foydalanuvchi tasdiqlagan) */
  confirmDuplicate: boolean;
}

export interface CreatePaymentResult {
  /** true: shu kalit bilan to'lov avval saqlangan, yangi yozuv yaratilmadi */
  replay: boolean;
  /** Birinchi qator (0) — chek shunga ulanadi */
  payments: PaymentWithStudent[];
}

async function paymentsOfOperation(centerId: string, head: { id: string; batchId: string | null }) {
  return prisma.payment.findMany({
    where: head.batchId ? { centerId, batchId: head.batchId } : { id: head.id, centerId },
    orderBy: [{ batchSeq: 'asc' }, { id: 'asc' }],
    include: paymentInclude,
  });
}

async function findReplay(centerId: string, key: string): Promise<CreatePaymentResult | null> {
  const hit = await prisma.paymentRequestKey.findUnique({
    where: { centerId_key: { centerId, key } },
    select: { paymentId: true },
  });
  if (!hit) return null;
  const head = await prisma.payment.findFirst({
    where: { id: hit.paymentId, centerId },
    select: { id: true, batchId: true },
  });
  if (!head) return null;
  const payments = await paymentsOfOperation(centerId, head);
  return payments.length ? { replay: true, payments } : null;
}

export async function createPayment(p: CreatePaymentParams): Promise<CreatePaymentResult> {
  const { centerId } = p;

  const student = await prisma.user.findFirst({
    where: { id: p.studentId, centerId, role: 'STUDENT' },
    select: { id: true },
  });
  if (!student) throw new PaymentError("Tanlangan o'quvchi topilmadi");

  const split = splitDiscount(p.lines, p.discount);
  if (!split.ok) throw new PaymentError(split.error, split.status ?? 400);

  // Shu kalit bilan to'lov avval saqlangan bo'lsa (qayta bosish, tarmoq uzilib qayta yuborish) — o'sha qaytariladi
  if (p.idempotencyKey) {
    const replay = await findReplay(centerId, p.idempotencyKey);
    if (replay) return replay;
  }

  // Guruhga belgilash faqat shu markazning va shu o'quvchiga tegishli guruhlariga
  const groupIds = [...new Set(p.lines.map((l) => l.groupId).filter((g): g is string => !!g))];
  if (groupIds.length > 0) {
    const found = await prisma.group.count({
      where: {
        id: { in: groupIds },
        centerId,
        OR: [{ students: { some: { studentId: p.studentId } } }, { charges: { some: { studentId: p.studentId } } }],
      },
    });
    if (found !== groupIds.length) {
      throw new PaymentError("Tanlangan guruh topilmadi yoki bu o'quvchiga tegishli emas");
    }
  }

  // Yaqinda xuddi shunday to'lov kiritilgan bo'lsa — ikki marta bosilgan bo'lishi mumkin: tasdiq so'raymiz
  const total = p.lines.reduce((s, l) => s + l.amount, 0);
  if (!p.confirmDuplicate) {
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MINUTES * 60_000);
    const recent = await prisma.payment.findMany({
      where: { centerId, studentId: p.studentId, forMonth: p.forMonth, voidedAt: null, paidAt: { gte: since } },
      select: { id: true, amount: true, batchId: true, paidAt: true },
    });
    const operations = new Map<string, { total: number; at: Date }>();
    for (const r of recent) {
      const k = r.batchId ?? r.id;
      const o = operations.get(k) ?? { total: 0, at: r.paidAt };
      o.total += r.amount;
      operations.set(k, o);
    }
    for (const o of operations.values()) {
      if (o.total === total) {
        // Ikki marta bosish: birinchi so'rov shu orada saqlab ulgurgan bo'lishi mumkin. Kalit bo'yicha
        // topilsa — bu takror to'lov emas, o'sha to'lovning o'zi (ogohlantirish emas, qayta o'ynatish).
        if (p.idempotencyKey) {
          const replay = await findReplay(centerId, p.idempotencyKey);
          if (replay) return replay;
        }
        throw new PaymentError(duplicateWarningText(total, (Date.now() - o.at.getTime()) / 60_000), 409, {
          duplicateWarning: true,
        });
      }
    }
  }

  const batchId = p.lines.length > 1 ? randomUUID() : null;
  try {
    const payments = await prisma.$transaction(async (tx) => {
      const rows: PaymentWithStudent[] = [];
      for (let i = 0; i < p.lines.length; i++) {
        const l = p.lines[i];
        const discount = split.discounts[i];
        rows.push(
          await tx.payment.create({
            data: {
              centerId,
              branchId: p.branchId,
              studentId: p.studentId,
              amount: l.amount,
              discount,
              discountReason: discount > 0 ? p.discountReason : null,
              method: l.method,
              methodLabel: l.methodLabel,
              purpose: l.purpose,
              groupId: l.groupId,
              forMonth: p.forMonth,
              notes: p.notes,
              batchId,
              batchSeq: i,
              createdById: p.userId,
            },
            include: paymentInclude,
          })
        );
      }
      if (p.idempotencyKey) {
        await tx.paymentRequestKey.create({
          data: { centerId, key: p.idempotencyKey, paymentId: rows[0].id },
        });
      }
      return rows;
    });
    return { replay: false, payments };
  } catch (e) {
    // Bir vaqtda ikki so'rov bir xil kalit bilan kelsa, ikkinchisining tranzaksiyasi bekor bo'ladi: birinchisini qaytaramiz
    if (p.idempotencyKey && isUnique(e)) {
      const replay = await findReplay(centerId, p.idempotencyKey);
      if (replay) return replay;
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Qaytarish
// ---------------------------------------------------------------------------

export interface RefundParams {
  centerId: string;
  paymentId: string;
  /** Berilsa, to'lov shu o'quvchiga tegishli bo'lishi shart (o'quvchi profilidan chaqirilganda) */
  studentId: string | null;
  /** null = qolgan qismi to'liq */
  amount: number | null;
  /** cleanReason() dan o'tgan sabab */
  reason: string;
  /** null = asl to'lov usuli */
  method: PaymentMethodKey | null;
  methodLabel: string | null;
  userId: string;
  idempotencyKey: string | null;
}

export async function refundPayment(p: RefundParams) {
  const { centerId } = p;

  if (p.idempotencyKey) {
    const prev = await prisma.paymentRefund.findFirst({ where: { centerId, idempotencyKey: p.idempotencyKey } });
    if (prev) {
      const payment = await prisma.payment.findFirst({ where: { id: prev.paymentId, centerId } });
      if (payment) return { replay: true, refund: prev, payment };
    }
  }

  const payment = await prisma.payment.findFirst({
    where: { id: p.paymentId, centerId, ...(p.studentId ? { studentId: p.studentId } : {}) },
  });
  if (!payment) throw new PaymentError("To'lov topilmadi", 404);

  const check = checkRefund(payment, p.amount);
  if (!check.ok) throw new PaymentError(check.error, check.status ?? 400);

  const method: PaymentMethodKey = p.method ?? payment.method;
  if (!isPaymentMethod(method)) throw new PaymentError("Qaytarish usuli noto'g'ri");
  const methodLabel = method === 'OTHER' ? cleanMethodLabel(p.methodLabel ?? payment.methodLabel) : null;
  if (method === 'OTHER' && !methodLabel) throw new PaymentError('"Boshqa" usul uchun nomini yozing');

  const now = new Date();
  try {
    const refund = await prisma.$transaction(async (tx) => {
      // Shartli UPDATE: qaytarilgan yig'indi to'lov summasidan oshmaydi, bekor qilingan to'lov qaytarilmaydi.
      // Bir vaqtda kelgan ikkinchi so'rov qatorni kutadi va yangi qiymat bo'yicha qayta tekshiriladi.
      const updated = await tx.$executeRaw`
        UPDATE "payments"
        SET "refunded_amount" = "refunded_amount" + ${check.amount},
            "refunded_at" = ${now},
            "refund_note" = COALESCE(${p.reason}, "refund_note")
        WHERE "id" = ${payment.id}
          AND "center_id" = ${centerId}
          AND "voided_at" IS NULL
          AND "refunded_amount" + ${check.amount} <= "amount"`;
      if (updated === 0) {
        const fresh = await tx.payment.findFirst({ where: { id: payment.id, centerId } });
        const again = fresh ? checkRefund(fresh, p.amount) : null;
        if (again && !again.ok) throw new PaymentError(again.error, again.status ?? 400);
        throw new PaymentError("To'lov holati o'zgargan. Sahifani yangilab, qayta urinib ko'ring", 409);
      }
      return tx.paymentRefund.create({
        data: {
          centerId,
          paymentId: payment.id,
          studentId: payment.studentId,
          amount: check.amount,
          reason: p.reason,
          method,
          methodLabel,
          createdById: p.userId,
          idempotencyKey: p.idempotencyKey,
          createdAt: now,
        },
      });
    });
    const updatedPayment = await prisma.payment.findFirstOrThrow({ where: { id: payment.id, centerId } });
    return { replay: false, refund, payment: updatedPayment };
  } catch (e) {
    if (p.idempotencyKey && isUnique(e)) {
      const prev = await prisma.paymentRefund.findFirst({ where: { centerId, idempotencyKey: p.idempotencyKey } });
      const current = prev
        ? await prisma.payment.findFirst({ where: { id: prev.paymentId, centerId } })
        : null;
      if (prev && current) return { replay: true, refund: prev, payment: current };
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Bekor qilish (o'chirish o'rniga)
// ---------------------------------------------------------------------------

/**
 * To'lovni bekor qiladi. Bo'lingan to'lov (bir nechta qator) butunlay bekor qilinadi: chek bitta bo'lgani uchun
 * bir qatorini alohida bekor qilib bo'lmaydi. Yozuvlar saqlanadi, lekin kirim va balansga kirmaydi.
 */
export async function voidPayment(p: { centerId: string; paymentId: string; reason: unknown; userId: string }) {
  const { centerId } = p;
  const target = await prisma.payment.findFirst({
    where: { id: p.paymentId, centerId },
    select: { id: true, batchId: true },
  });
  if (!target) throw new PaymentError("To'lov topilmadi", 404);

  const rows = await prisma.payment.findMany({
    where: target.batchId ? { centerId, batchId: target.batchId } : { id: target.id, centerId },
    include: { student: { select: { fullName: true } } },
    orderBy: [{ batchSeq: 'asc' }, { id: 'asc' }],
  });
  const check = checkVoid(rows, p.reason);
  if (!check.ok) throw new PaymentError(check.error, check.status ?? 400);

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Shartli: bir vaqtda qaytarish yoki boshqa bekor qilish kelgan bo'lsa, hech narsa o'zgarmaydi
    const res = await tx.payment.updateMany({
      where: { centerId, id: { in: rows.map((r) => r.id) }, voidedAt: null, refundedAmount: 0 },
      data: { voidedAt: now, voidedById: p.userId, voidReason: check.reason },
    });
    if (res.count !== rows.length) {
      throw new PaymentError("To'lov holati o'zgargan. Sahifani yangilab, qayta urinib ko'ring", 409);
    }
  });
  return { rows, reason: check.reason, voidedAt: now };
}

// ---------------------------------------------------------------------------
// To'lov oynasi uchun o'quvchi qidirish
// ---------------------------------------------------------------------------

export interface PaymentStudentHit {
  id: string;
  fullName: string;
  phone: string | null;
  studentCode: string | null;
  isActive: boolean;
  /** Manfiy = qarz */
  balance: number;
  groups: { id: string; name: string }[];
}

/** Ism, telefon yoki o'quvchi ID'si bo'yicha (faqat shu markaz). Bo'sh so'rov — faol o'quvchilar alifbo tartibida. */
export async function searchPaymentStudents(centerId: string, rawQuery: string, limit = 20): Promise<PaymentStudentHit[]> {
  const q = rawQuery.trim().slice(0, 80);
  // Telefon bo'yicha qidiruv: so'rovda kamida 3 ta raqam bo'lsa yoki so'rov faqat raqam/belgilardan iborat bo'lsa.
  // Aks holda ismdagi bitta raqam ("Karimov 6") telefon raqamlariga tasodifan mos kelib, natijani ifloslantiradi.
  const digits = q.replace(/[^\d+]/g, '');
  const phoneSearch = digits.length >= 3 || (digits.length > 0 && /^[\d+\s()-]+$/.test(q));
  const students = await prisma.user.findMany({
    where: {
      centerId,
      role: 'STUDENT',
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' as const } },
              ...(phoneSearch ? [{ phone: { contains: digits } }] : []),
              { studentCode: { contains: q.toUpperCase().replace(/[\s-]+/g, '') } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    take: Math.min(Math.max(limit, 1), 50),
    select: {
      id: true,
      fullName: true,
      phone: true,
      studentCode: true,
      isActive: true,
      enrollments: { select: { group: { select: { id: true, name: true } } } },
    },
  });
  if (students.length === 0) return [];
  const balances = await getBalances(
    centerId,
    students.map((s) => s.id)
  );
  return students.map((s) => ({
    id: s.id,
    fullName: s.fullName,
    phone: s.phone,
    studentCode: s.studentCode,
    isActive: s.isActive,
    balance: balances.get(s.id)?.balance ?? 0,
    groups: s.enrollments.map((e) => ({ id: e.group.id, name: e.group.name })),
  }));
}
