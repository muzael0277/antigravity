/**
 * To'lov qoidalari (sof funksiyalar, bazaga murojaat yo'q): bo'lingan to'lov qatorlarini tekshirish,
 * chegirmani taqsimlash, qaytarish va bekor qilish shartlari, takror yuborishdan himoya kaliti.
 *
 * Server (`payment-service.ts`) va brauzer (to'lov oynasi) bir xil qoidalarni ishlatadi, shuning uchun
 * xato matnlari ham bir xil. Pul — butun so'm; `@/` importlari yo'q, `node --test` da ishlaydi.
 */
import { formatMoney } from './money-input.ts';
import {
  DEFAULT_METHOD,
  DEFAULT_PURPOSE,
  cleanMethodLabel,
  creditsTuition,
  isPaymentMethod,
  isPaymentPurpose,
  type PaymentMethodKey,
  type PaymentPurposeKey,
} from './payment-methods.ts';
import { MAX_MONEY, parseMoney } from './validate.ts';

export interface Fail {
  ok: false;
  error: string;
  /** HTTP holati (bo'lmasa 400) */
  status?: number;
}

const fail = (error: string, status?: number): Fail => ({ ok: false, error, ...(status ? { status } : {}) });

// ---------------------------------------------------------------------------
// To'lov qatorlari (bo'lingan to'lov)
// ---------------------------------------------------------------------------

/** Bitta to'lov bir nechta usul/maqsadga shuncha qatorgacha bo'linadi */
export const MAX_SPLIT_LINES = 6;

export interface PaymentLine {
  amount: number;
  method: PaymentMethodKey;
  /** Faqat method = OTHER bo'lganda: foydalanuvchi yozgan usul nomi */
  methodLabel: string | null;
  purpose: PaymentPurposeKey;
  /** Guruhga belgilash (hisobot uchun; balansga ta'sir qilmaydi) */
  groupId: string | null;
}

function emptyish(v: unknown): boolean {
  return v === undefined || v === null || v === '';
}

function normalizeLine(raw: unknown, prefix: string): { ok: true; line: PaymentLine } | Fail {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(`${prefix}noto'g'ri qator`);
  const r = raw as Record<string, unknown>;

  const amountRaw = r.amount;
  const amount = typeof amountRaw === 'number' || typeof amountRaw === 'string' ? parseMoney(amountRaw) : null;
  if (amount === null) {
    return fail(`${prefix}summani to'g'ri kiriting (0 dan katta, ${formatMoney(MAX_MONEY)} dan oshmasin)`);
  }

  const method = emptyish(r.method) ? DEFAULT_METHOD : r.method;
  if (!isPaymentMethod(method)) return fail(`${prefix}to'lov usuli noto'g'ri`);
  const methodLabel = method === 'OTHER' ? cleanMethodLabel(r.methodLabel) : null;
  if (method === 'OTHER' && !methodLabel) return fail(`${prefix}"Boshqa" usul uchun nomini yozing`);

  const purpose = emptyish(r.purpose) ? DEFAULT_PURPOSE : r.purpose;
  if (!isPaymentPurpose(purpose)) return fail(`${prefix}to'lov maqsadi noto'g'ri`);

  let groupId: string | null = null;
  if (!emptyish(r.groupId)) {
    if (typeof r.groupId !== 'string') return fail(`${prefix}guruh noto'g'ri`);
    groupId = r.groupId.trim().slice(0, 64) || null;
  }

  return { ok: true, line: { amount, method, methodLabel, purpose, groupId } };
}

/**
 * So'rov tanasidagi qatorlarni tekshiradi. `lines` bo'lmasa, eski bitta to'lov shakli
 * (`amount`, `method`, ...) bitta qator sifatida qabul qilinadi — eski mijozlar buzilmaydi.
 * Noto'g'ri usul jimgina "naqd"ga aylantirilmaydi: xato qaytariladi.
 */
export function normalizeLines(body: Record<string, unknown>): { ok: true; lines: PaymentLine[]; total: number } | Fail {
  let rawLines: unknown[];
  if (Array.isArray(body.lines)) {
    rawLines = body.lines;
  } else if (body.lines === undefined || body.lines === null) {
    rawLines = [
      {
        amount: body.amount,
        method: body.method,
        methodLabel: body.methodLabel,
        purpose: body.purpose,
        groupId: body.groupId,
      },
    ];
  } else {
    return fail("To'lov qatorlari noto'g'ri");
  }
  if (rawLines.length === 0) return fail("Kamida bitta to'lov qatori kerak");
  if (rawLines.length > MAX_SPLIT_LINES) {
    return fail(`To'lov ${MAX_SPLIT_LINES} tadan ko'p qatorga bo'linmaydi`);
  }

  const lines: PaymentLine[] = [];
  let total = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const r = normalizeLine(rawLines[i], rawLines.length > 1 ? `${i + 1}-qator: ` : '');
    if (!r.ok) {
      // Birinchi harfni bosh harf qilamiz ("summani ..." → "Summani ...")
      return fail(r.error.charAt(0).toUpperCase() + r.error.slice(1));
    }
    lines.push(r.line);
    total += r.line.amount;
  }
  if (total > MAX_MONEY) return fail(`Jami summa ${formatMoney(MAX_MONEY)} so'mdan oshmasin`);
  return { ok: true, lines, total };
}

// ---------------------------------------------------------------------------
// Chegirma
// ---------------------------------------------------------------------------

/**
 * Chegirma o'qish qarzini yopadi, shuning uchun u faqat birinchi "o'qish to'lovi" qatoriga yoziladi.
 * O'qish to'lovi qatori bo'lmasa chegirma berib bo'lmaydi.
 */
export function splitDiscount(lines: PaymentLine[], discount: number): { ok: true; discounts: number[] } | Fail {
  const discounts = lines.map(() => 0);
  if (!(discount > 0)) return { ok: true, discounts };
  const idx = lines.findIndex((l) => creditsTuition(l.purpose));
  if (idx < 0) return fail("Chegirma faqat o'qish to'lovi uchun beriladi");
  discounts[idx] = discount;
  return { ok: true, discounts };
}

/** Chegirma berilganda sabab majburiy (nazorat uchun); chegirma bo'lmasa sabab saqlanmaydi */
export function discountReasonFor(discount: number, raw: unknown): { ok: true; reason: string | null } | Fail {
  if (!(discount > 0)) return { ok: true, reason: null };
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  if (s.length < 3) return fail('Chegirma sababini yozing (kamida 3 belgi)');
  return { ok: true, reason: s };
}

// ---------------------------------------------------------------------------
// Qaytarish va bekor qilish
// ---------------------------------------------------------------------------

export interface RefundablePayment {
  amount: number;
  refundedAmount: number;
  voidedAt?: Date | string | null;
}

/** Hali qaytarilmagan qismi (naqd to'langan summa − qaytarilgan) */
export function refundRemaining(p: Pick<RefundablePayment, 'amount' | 'refundedAmount'>): number {
  return Math.max(0, p.amount - p.refundedAmount);
}

/**
 * Qaytarish summasini tekshiradi. `requested` bo'sh (null/undefined) bo'lsa — qolgan qismi to'liq qaytariladi.
 * Qisman qaytarish ham, to'liq ham yangi yozuv sifatida saqlanadi: asl to'lov o'chirilmaydi.
 */
export function checkRefund(
  p: RefundablePayment,
  requested: number | null | undefined
): { ok: true; amount: number; remaining: number } | Fail {
  if (p.voidedAt) return fail("Bekor qilingan to'lovni qaytarib bo'lmaydi", 409);
  const remaining = refundRemaining(p);
  if (remaining <= 0) return fail("Bu to'lov allaqachon to'liq qaytarilgan", 409);
  const amount = requested ?? remaining;
  if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) {
    return fail(`Qaytarish summasi 1 dan ${formatMoney(remaining)} gacha bo'lishi kerak`);
  }
  return { ok: true, amount, remaining };
}

/** Sabab: majburiy, kamida 3 belgi (qaytarish va bekor qilishda) */
export function cleanReason(raw: unknown, max = 300): string | null {
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  return s.length >= 3 ? s : null;
}

/**
 * To'lovni (yoki bo'lingan to'lovning hamma qatorini) bekor qilish mumkinmi?
 * Qaytarish yozuvi bor to'lov bekor qilinmaydi — avval qaytarish tarixi saqlanib qolishi kerak.
 */
export function checkVoid(
  rows: { voidedAt?: Date | string | null; refundedAmount: number }[],
  reasonRaw: unknown
): { ok: true; reason: string } | Fail {
  if (rows.length === 0) return fail("To'lov topilmadi", 404);
  if (rows.every((r) => r.voidedAt)) return fail("To'lov allaqachon bekor qilingan", 409);
  if (rows.some((r) => r.refundedAmount > 0)) {
    return fail("Qaytarilgan to'lovni bekor qilib bo'lmaydi: qaytarish tarixi saqlanadi", 409);
  }
  const reason = cleanReason(reasonRaw);
  if (!reason) return fail('Bekor qilish sababini yozing (kamida 3 belgi)');
  return { ok: true, reason };
}

// ---------------------------------------------------------------------------
// Holat belgilari
// ---------------------------------------------------------------------------

export interface PaymentStateLike {
  voidedAt?: Date | string | null;
  purpose?: string | null;
}

/** Kirim hisoblanadimi (bekor qilinganlar hisobga kirmaydi; qaytarilgani alohida ayriladi) */
export function countsAsIncome(p: PaymentStateLike): boolean {
  return !p.voidedAt;
}

/** O'qish balansini oshiradimi: bekor qilinmagan va maqsadi "o'qish to'lovi" (eski yozuvlar ham shunday) */
export function affectsTuitionBalance(p: PaymentStateLike): boolean {
  return !p.voidedAt && creditsTuition(p.purpose);
}

// ---------------------------------------------------------------------------
// Takror yuborishdan himoya
// ---------------------------------------------------------------------------

const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Brauzer to'lov oynasi ochilganda yaratgan tasodifiy kalit (UUID); noto'g'ri bo'lsa null */
export function normalizeIdempotencyKey(raw: unknown): string | null {
  return typeof raw === 'string' && KEY_RE.test(raw) ? raw : null;
}

/** Xuddi shunday to'lov shuncha daqiqa ichida kiritilgan bo'lsa, ikki marta bosilgan bo'lishi mumkin */
export const DUPLICATE_WINDOW_MINUTES = 10;

export function duplicateWarningText(total: number, minutesAgo: number): string {
  const when = minutesAgo < 1 ? 'hozirgina' : `${Math.round(minutesAgo)} daqiqa oldin`;
  return `Xuddi shunday to'lov (${formatMoney(total)} so'm) ${when} kiritilgan. Baribir yana saqlansinmi?`;
}
