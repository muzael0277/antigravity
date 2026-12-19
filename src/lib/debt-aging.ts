/**
 * Qarzdorlar CRM (Phase 6) uchun SOF funksiyalar (bazaga murojaat yo'q, `@/` importlari yo'q).
 *
 * - Qarz yoshi: to'lanmagan qoldiq eng eski hisobdan boshlab yopiladi (FIFO): to'lovlar avval eng eski hisoblarni qoplaydi,
 *   qolgan (to'lanmagan) qismlar muddatiga qarab qarz yoshi oralig'iga tushadi.
 * - Muddat = hisob davri boshi + markazning imtiyozli kunlari (Phase 5 siyosati).
 * - Bog'lanish kiritish va eslatma takrorlanishidan himoya qoidalari.
 *
 * Balans formulasi o'zgarmagan: qoldiq = hisoblar (sof) − kreditlar. Bu yerda faqat qoldiq QAYSI hisoblarga tegishli ekani aniqlanadi.
 */
import { addDays, isYmd } from './billing.ts';

// ---------------------------------------------------------------------------
// Bog'lanish holatlari va kanallari
// ---------------------------------------------------------------------------

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const CONTACT_CHANNELS = ['CALL', 'SMS', 'TELEGRAM', 'VISIT', 'OTHER', 'REMINDER'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];
export const CONTACT_CHANNEL_LABELS: Record<ContactChannel, string> = {
  CALL: "Qo'ng'iroq",
  SMS: 'SMS',
  TELEGRAM: 'Telegram',
  VISIT: 'Tashrif',
  OTHER: 'Boshqa',
  REMINDER: 'Avtomatik eslatma',
};

/** Qat'iy kalendar sana (2026-02-30 kabilar rad etiladi) */
export function isRealYmd(v: unknown): v is string {
  return isYmd(v) && addDays(v, 0) === v;
}

// ---------------------------------------------------------------------------
// Qarz yoshi
// ---------------------------------------------------------------------------

export interface AgingBucket {
  key: 'CURRENT' | 'D1_7' | 'D8_15' | 'D16_30' | 'D31_60' | 'D60P';
  label: string;
  /** Muddati o'tgan kunlar oralig'i (kiritilgan) */
  min: number;
  max: number | null;
}

export const AGING_BUCKETS: readonly AgingBucket[] = [
  { key: 'CURRENT', label: 'Muddati kelmagan', min: -Infinity, max: 0 },
  { key: 'D1_7', label: '1–7 kun', min: 1, max: 7 },
  { key: 'D8_15', label: '8–15 kun', min: 8, max: 15 },
  { key: 'D16_30', label: '16–30 kun', min: 16, max: 30 },
  { key: 'D31_60', label: '31–60 kun', min: 31, max: 60 },
  { key: 'D60P', label: "60 kundan ortiq", min: 61, max: null },
];

export type AgingKey = AgingBucket['key'];
export const isAgingKey = (v: unknown): v is AgingKey => AGING_BUCKETS.some((b) => b.key === v);

/** Ikki sana orasidagi kunlar (to - from) */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Muddati o'tgan kunlar soni (muddati kelmagan bo'lsa 0 yoki manfiy) → oraliq */
export function bucketOf(overdueDays: number): AgingBucket {
  for (const b of AGING_BUCKETS) {
    if (overdueDays >= b.min && (b.max === null || overdueDays <= b.max)) return b;
  }
  return AGING_BUCKETS[AGING_BUCKETS.length - 1];
}

export interface DebtCharge {
  id: string;
  /** To'lov muddati (YYYY-MM-DD) */
  due: string;
  /** Sof summa: hisob − qaytarishlar */
  net: number;
}

export interface UnpaidPart {
  id: string;
  due: string;
  unpaid: number;
}

/**
 * Qoldiqni hisoblarga taqsimlash (FIFO). `outstanding` = hozirgi qarz (balansning manfiysi).
 * Kreditlar = jami sof hisob − qoldiq; ular eng eski muddatdan boshlab yopadi. Natija: to'lanmagan qismlar (yig'indisi = qoldiq).
 * Hisoblardan ortiq qoldiq (nazariy holat) eng eski qismga qo'shiladi, shunda yig'indi doim qoldiqqa teng.
 */
export function allocateDebt(charges: DebtCharge[], outstanding: number): UnpaidPart[] {
  const debt = Math.max(0, Math.round(outstanding));
  if (debt === 0) return [];
  const live = charges
    .filter((c) => c.net > 0)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.id < b.id ? -1 : 1));
  if (live.length === 0) return [];
  const total = live.reduce((s, c) => s + c.net, 0);
  let credit = Math.max(0, total - debt);
  const parts: UnpaidPart[] = [];
  for (const c of live) {
    const covered = Math.min(c.net, credit);
    credit -= covered;
    const unpaid = c.net - covered;
    if (unpaid > 0) parts.push({ id: c.id, due: c.due, unpaid });
  }
  const sum = parts.reduce((s, p) => s + p.unpaid, 0);
  if (sum < debt && parts.length > 0) parts[0] = { ...parts[0], unpaid: parts[0].unpaid + (debt - sum) };
  return parts;
}

export interface DebtAgeResult {
  /** Eng eski to'lanmagan qismning muddati */
  oldestDue: string | null;
  /** Muddati o'tgan kunlar (eng eski qism bo'yicha); muddati kelmagan bo'lsa 0 */
  ageDays: number;
  bucket: AgingKey;
  /** Har bir oraliqdagi qoldiq summa */
  byBucket: Record<AgingKey, number>;
}

const emptyBuckets = (): Record<AgingKey, number> => ({ CURRENT: 0, D1_7: 0, D8_15: 0, D16_30: 0, D31_60: 0, D60P: 0 });

export function debtAge(parts: UnpaidPart[], today: string): DebtAgeResult {
  const byBucket = emptyBuckets();
  let oldest: string | null = null;
  for (const p of parts) {
    byBucket[bucketOf(daysBetween(p.due, today)).key] += p.unpaid;
    if (oldest === null || p.due < oldest) oldest = p.due;
  }
  const overdue = oldest === null ? 0 : Math.max(0, daysBetween(oldest, today));
  return { oldestDue: oldest, ageDays: overdue, bucket: bucketOf(oldest === null ? 0 : daysBetween(oldest, today)).key, byBucket };
}

/** Hisobning muddati: davr boshi (yoki dars/oy sanasi) + imtiyozli kunlar; bilmasa yaratilgan sana */
export function chargeDue(
  c: { periodStart: string | null; period: string | null; createdYmd: string },
  graceDays: number
): string {
  const base =
    c.periodStart && isRealYmd(c.periodStart)
      ? c.periodStart
      : c.period && isRealYmd(c.period)
        ? c.period
        : c.period && /^\d{4}-\d{2}$/.test(c.period)
          ? `${c.period}-01`
          : c.createdYmd;
  return addDays(base, Math.max(0, Math.round(graceDays)));
}

export interface AgingSummaryRow {
  key: AgingKey;
  label: string;
  /** Qoldiq summasi (shu oraliqdagi) */
  amount: number;
  /** Shu oraliqda qoldig'i bor o'quvchilar soni */
  students: number;
}

/** Hamma qarzdorlar bo'yicha yig'indi (har bir hisobning o'z yoshi bo'yicha) */
export function summarizeAging(perStudent: Record<AgingKey, number>[]): AgingSummaryRow[] {
  return AGING_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    amount: perStudent.reduce((s, r) => s + r[b.key], 0),
    students: perStudent.filter((r) => r[b.key] > 0).length,
  }));
}

// ---------------------------------------------------------------------------
// Kuzatuv: va'da, keyingi bog'lanish
// ---------------------------------------------------------------------------

export interface FollowUpInput {
  status: string;
  promisedDate: string | null;
  nextContactAt: string | null;
}

export interface FollowUpState {
  /** Keyingi bog'lanish sanasi o'tib ketgan */
  followUpDue: boolean;
  /** Va'da qilingan sana o'tgan, qarz hali bor */
  brokenPromise: boolean;
}

export function followUpState(r: FollowUpInput, today: string): FollowUpState {
  const closed = r.status === 'RESOLVED';
  return {
    followUpDue: !closed && !!r.nextContactAt && r.nextContactAt <= today,
    brokenPromise: !closed && !!r.promisedDate && r.promisedDate < today,
  };
}

// ---------------------------------------------------------------------------
// Bog'lanishni kiritish
// ---------------------------------------------------------------------------

export interface ContactInput {
  status: string | null;
  channel: ContactChannel;
  note: string | null;
  promisedDate: string | null;
  promisedAmount: number | null;
  nextContactAt: string | null;
  /** `undefined` = o'zgartirmaslik, `null` = olib tashlash */
  responsibleId: string | null | undefined;
}

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  return s ? s.slice(0, max) : null;
};

/** API kirishi. `statuses` — ruxsat etilgan holatlar ro'yxati (billing.ts dagi CONTACT_STATUSES). */
export function parseContactInput(
  body: Record<string, unknown>,
  statuses: readonly string[],
  today: string
): ParseResult<ContactInput> {
  let status: string | null = null;
  if (body.contactStatus !== undefined && body.contactStatus !== null && body.contactStatus !== '') {
    if (!statuses.includes(String(body.contactStatus))) return { ok: false, error: "Bog'lanish holati noto'g'ri" };
    status = String(body.contactStatus);
  }
  let channel: ContactChannel = 'OTHER';
  if (body.channel !== undefined && body.channel !== null && body.channel !== '') {
    if (!(CONTACT_CHANNELS as readonly string[]).includes(String(body.channel)) || body.channel === 'REMINDER') {
      return { ok: false, error: "Bog'lanish usuli noto'g'ri" };
    }
    channel = body.channel as ContactChannel;
  }
  const dateField = (v: unknown, label: string): ParseResult<string | null> => {
    if (v === undefined || v === null || v === '') return { ok: true, data: null };
    if (!isRealYmd(v)) return { ok: false, error: `${label} sanasi noto'g'ri` };
    return { ok: true, data: v };
  };
  const promised = dateField(body.promisedDate, "Va'da qilingan to'lov");
  if (!promised.ok) return promised;
  const next = dateField(body.nextContactAt, 'Keyingi bog\'lanish');
  if (!next.ok) return next;
  if (next.data && next.data < today) return { ok: false, error: "Keyingi bog'lanish sanasi o'tmishda bo'lmasin" };
  if (status === 'PROMISED' && !promised.data) return { ok: false, error: "Va'da qilingan to'lov sanasini kiriting" };

  let promisedAmount: number | null = null;
  if (body.promisedAmount !== undefined && body.promisedAmount !== null && body.promisedAmount !== '') {
    const n = Number(body.promisedAmount);
    if (!Number.isInteger(n) || n <= 0 || n > 2_000_000_000) return { ok: false, error: "Va'da qilingan summani to'g'ri kiriting" };
    promisedAmount = n;
  }

  let responsibleId: string | null | undefined;
  if (body.responsibleId !== undefined) {
    responsibleId = body.responsibleId === null || body.responsibleId === '' ? null : String(body.responsibleId);
  }
  const note = clean(body.note, 1000);
  if (status === null && note === null && !promised.data && !next.data && responsibleId === undefined) {
    return { ok: false, error: "Holat, izoh yoki sanani kiriting" };
  }
  return {
    ok: true,
    data: { status, channel, note, promisedDate: promised.data, promisedAmount, nextContactAt: next.data, responsibleId },
  };
}

// ---------------------------------------------------------------------------
// Eslatmalar: takrorlanishdan himoya
// ---------------------------------------------------------------------------

export const MAX_COOLDOWN_DAYS = 30;
export const DEFAULT_COOLDOWN_DAYS = 3;

export function parseCooldownDays(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return DEFAULT_COOLDOWN_DAYS;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= MAX_COOLDOWN_DAYS ? n : null;
}

/** Shu vaqtdan keyin yuborilgan eslatma "yaqinda yuborilgan" hisoblanadi */
export function cooldownSince(now: Date, cooldownDays: number): Date {
  return new Date(now.getTime() - cooldownDays * 86_400_000);
}

/** Bir kunda bitta o'quvchi/qabul qiluvchi/kanal uchun bitta eslatma (qayta bosilsa ham takrorlanmaydi) */
export function reminderRef(ymd: string, studentId: string): string {
  return `REM:${ymd}/${studentId}`;
}
