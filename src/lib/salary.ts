/**
 * O'qituvchi va xodimlar ish haqi (stavkalar va oylik vedomost) uchun SOF funksiyalar.
 * Bazaga murojaat yo'q: serverda ham, `node --test` da ham ishlaydi, shuning uchun `@/` importlari yo'q.
 *
 * Qoidalar (EduSys uslubida):
 * - Stavka turlari:
 *   PER_STUDENT     — guruhdagi har bir o'quvchi uchun oyiga belgilangan summa;
 *   REVENUE_PERCENT — guruhning shu oydagi tushumidan foiz;
 *   PER_ATTENDANCE  — o'qituvchi darslaridagi har bir "Keldi" / "Kechikdi" belgisi uchun summa;
 *   FIXED_MONTHLY   — qat'iy oylik (guruhga bog'liq emas, boshqa xodimlar uchun ham).
 * - Guruh uchun BITTA stavka tanlanadi: aniqroq doira ustun (guruh > kurs > umumiy), keyin
 *   o'quvchilar soni oralig'i berilgani, keyin eng kech `validFrom`, keyin eng yangi yaratilgani.
 *   Oraliq (minStudents..maxStudents, ikkalasi ham kiradi) guruh hajmiga mos kelmasa, stavka tanlanmaydi.
 * - Qat'iy oylik (FIXED_MONTHLY) xodim uchun bitta: o'sha oyda amal qiladiganlardan eng oxirgisi.
 * - Summalar butun so'mgacha yaxlitlanadi (foiz uchun Math.round). Manfiy tushum 0 deb olinadi.
 */

export type SalaryRateType = 'PER_STUDENT' | 'REVENUE_PERCENT' | 'PER_ATTENDANCE' | 'FIXED_MONTHLY';

export const SALARY_RATE_TYPES: SalaryRateType[] = [
  'PER_STUDENT',
  'REVENUE_PERCENT',
  'PER_ATTENDANCE',
  'FIXED_MONTHLY',
];

/** Guruhga bog'liq stavka turlari (FIXED_MONTHLY dan tashqari) */
export const GROUP_RATE_TYPES: SalaryRateType[] = ['PER_STUDENT', 'REVENUE_PERCENT', 'PER_ATTENDANCE'];

export const SALARY_RATE_LABELS: Record<SalaryRateType, string> = {
  PER_STUDENT: "Har bir o'quvchi uchun",
  REVENUE_PERCENT: 'Guruh tushumidan foiz',
  PER_ATTENDANCE: 'Har bir davomat uchun',
  FIXED_MONTHLY: "Qat'iy oylik",
};

export const isSalaryRateType = (v: unknown): v is SalaryRateType =>
  typeof v === 'string' && (SALARY_RATE_TYPES as string[]).includes(v);

export const MAX_SALARY_MONEY = 2_000_000_000;
export const MAX_GROUP_SIZE = 10_000;

// ---------------------------------------------------------------------------
// Rollar (Role satri: '@prisma/client' importisiz)
// ---------------------------------------------------------------------------

/** Stavka qo'shish/tahrirlash va ish haqi to'lash: ADMIN, MANAGER, ACCOUNTANT */
export function canManageSalaries(role: string): boolean {
  return role === 'ADMIN' || role === 'MANAGER' || role === 'ACCOUNTANT';
}

/** Butun markaz vedomostini ko'rish (moliyani ko'radigan rollar; RECEPTION faqat ko'radi) */
export function canViewAllPayroll(role: string): boolean {
  return canManageSalaries(role) || role === 'RECEPTION';
}

/** Vedomost sahifasini ochish: yuqoridagilar va o'qituvchi (faqat o'zinikini) */
export function canOpenPayroll(role: string): boolean {
  return canViewAllPayroll(role) || role === 'TEACHER';
}

/** Ish haqi olishi mumkin bo'lgan rollar (o'quvchi va ota-ona emas) */
export function isStaffRole(role: string): boolean {
  return role !== 'STUDENT' && role !== 'PARENT';
}

// ---------------------------------------------------------------------------
// Oylar
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

export const isMonth = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export const UZ_MONTHS = [
  'Yanvar',
  'Fevral',
  'Mart',
  'Aprel',
  'May',
  'Iyun',
  'Iyul',
  'Avgust',
  'Sentabr',
  'Oktabr',
  'Noyabr',
  'Dekabr',
];

/** "2026-12" -> "Dekabr 2026" */
export function monthLabel(month: string): string {
  if (!isMonth(month)) return month;
  const [y, m] = month.split('-').map(Number);
  return `${UZ_MONTHS[m - 1]} ${y}`;
}

/** "2026-12" -> "2026-12-31" */
export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// ---------------------------------------------------------------------------
// Stavka tanlash
// ---------------------------------------------------------------------------

export interface RateLike {
  id: string;
  type: string;
  amount: number;
  percent: number | null;
  groupId: string | null;
  courseId: string | null;
  minStudents: number | null;
  maxStudents: number | null;
  validFrom: string; // YYYY-MM
  validTo: string | null; // YYYY-MM
  createdAt?: Date | string | null;
}

/** Stavka shu oyda amal qiladimi (validFrom <= oy <= validTo) */
export function rateActiveInMonth(rate: Pick<RateLike, 'validFrom' | 'validTo'>, month: string): boolean {
  if (rate.validFrom > month) return false;
  if (rate.validTo && rate.validTo < month) return false;
  return true;
}

/** Guruh hajmi oralig'iga mosmi (chegaralar kiradi; bo'sh chegara = cheklanmagan) */
export function sizeMatches(rate: Pick<RateLike, 'minStudents' | 'maxStudents'>, students: number): boolean {
  if (rate.minStudents != null && students < rate.minStudents) return false;
  if (rate.maxStudents != null && students > rate.maxStudents) return false;
  return true;
}

/** 0 = mos emas, 1 = umumiy, 2 = kurs, 3 = aynan shu guruh */
export function scopeLevel(
  rate: Pick<RateLike, 'groupId' | 'courseId'>,
  group: { id: string; courseId: string | null }
): number {
  if (rate.groupId) return rate.groupId === group.id ? 3 : 0;
  if (rate.courseId) return rate.courseId === group.courseId ? 2 : 0;
  return 1;
}

const hasRange = (r: RateLike) => r.minStudents != null || r.maxStudents != null;
const created = (r: RateLike) => (r.createdAt ? new Date(r.createdAt).getTime() : 0);

/** Ikki stavkadan qaysi biri ustun (manfiy = a ustun) */
function compareRates(a: RateLike, b: RateLike, group: { id: string; courseId: string | null }): number {
  const s = scopeLevel(b, group) - scopeLevel(a, group);
  if (s !== 0) return s;
  const r = Number(hasRange(b)) - Number(hasRange(a));
  if (r !== 0) return r;
  if (a.validFrom !== b.validFrom) return a.validFrom > b.validFrom ? -1 : 1;
  const c = created(b) - created(a);
  if (c !== 0) return c;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Guruh uchun qo'llaniladigan stavka (yo'q bo'lsa null) */
export function pickGroupRate<T extends RateLike>(
  rates: T[],
  ctx: { month: string; groupId: string; courseId: string | null; studentCount: number }
): T | null {
  const group = { id: ctx.groupId, courseId: ctx.courseId };
  const candidates = rates.filter(
    (r) =>
      (GROUP_RATE_TYPES as string[]).includes(r.type) &&
      rateActiveInMonth(r, ctx.month) &&
      scopeLevel(r, group) > 0 &&
      sizeMatches(r, ctx.studentCount)
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => compareRates(a, b, group))[0];
}

/** Xodimning shu oydagi qat'iy oyligi (bir nechta bo'lsa eng oxirgisi) */
export function pickFixedRate<T extends RateLike>(rates: T[], month: string): T | null {
  const list = rates.filter((r) => r.type === 'FIXED_MONTHLY' && rateActiveInMonth(r, month));
  if (list.length === 0) return null;
  return [...list].sort((a, b) => {
    if (a.validFrom !== b.validFrom) return a.validFrom > b.validFrom ? -1 : 1;
    const c = created(b) - created(a);
    if (c !== 0) return c;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  })[0];
}

// ---------------------------------------------------------------------------
// Hisoblash
// ---------------------------------------------------------------------------

export interface GroupMonthStats {
  /** Shu oyda guruhda bo'lgan o'quvchilar soni */
  studentCount: number;
  /** Guruh tushumi: shu oy hisoblari (Charge, ACTIVE) − ularning qaytarilgani */
  revenue: number;
  /** O'qituvchi darslaridagi "Keldi" va "Kechikdi" belgilari soni */
  attendanceMarks: number;
}

/** Bitta stavka bo'yicha guruh uchun hisoblangan summa (butun so'm) */
export function accrueGroup(
  rate: Pick<RateLike, 'type' | 'amount' | 'percent'>,
  stats: GroupMonthStats
): number {
  switch (rate.type) {
    case 'PER_STUDENT':
      return Math.max(0, Math.round(rate.amount * Math.max(0, stats.studentCount)));
    case 'PER_ATTENDANCE':
      return Math.max(0, Math.round(rate.amount * Math.max(0, stats.attendanceMarks)));
    case 'REVENUE_PERCENT': {
      const revenue = Math.max(0, stats.revenue);
      const pct = Math.max(0, rate.percent ?? 0);
      return Math.round((revenue * pct) / 100);
    }
    default:
      return 0;
  }
}

export interface PayrollGroupInput extends GroupMonthStats {
  id: string;
  name: string;
  courseId: string | null;
  courseName?: string | null;
}

export interface PayrollGroupLine<T extends RateLike = RateLike> extends PayrollGroupInput {
  rate: T | null;
  sum: number;
}

export interface StaffPayroll<T extends RateLike = RateLike> {
  groups: PayrollGroupLine<T>[];
  fixedRate: T | null;
  fixedSum: number;
  groupsSum: number;
  accrued: number;
}

/** Bitta xodimning oylik hisoblanishi: guruhlar bo'yicha + qat'iy oylik */
export function computeStaffPayroll<T extends RateLike>(input: {
  month: string;
  rates: T[];
  groups: PayrollGroupInput[];
}): StaffPayroll<T> {
  const groups = input.groups.map((g) => {
    const rate = pickGroupRate(input.rates, {
      month: input.month,
      groupId: g.id,
      courseId: g.courseId,
      studentCount: g.studentCount,
    });
    return { ...g, rate, sum: rate ? accrueGroup(rate, g) : 0 };
  });
  const fixedRate = pickFixedRate(input.rates, input.month);
  const fixedSum = fixedRate ? Math.max(0, Math.round(fixedRate.amount)) : 0;
  const groupsSum = groups.reduce((s, g) => s + g.sum, 0);
  return { groups, fixedRate, fixedSum, groupsSum, accrued: groupsSum + fixedSum };
}

/** Qoldiq = hisoblangan − to'langan (manfiy = ortiqcha to'langan) */
export function remainderOf(accrued: number, paid: number): number {
  return accrued - paid;
}

/**
 * To'lovni tekshirish: qoldiqdan ko'p bo'lsa `overpay` (ortiqcha qism `excess`).
 * Ortiqcha to'lov faqat foydalanuvchi alohida tasdiqlasa qabul qilinadi (avans).
 */
export function checkSalaryPayment(remainder: number, amount: number): { overpay: boolean; excess: number } {
  const excess = amount - Math.max(0, remainder);
  return { overpay: excess > 0, excess: Math.max(0, excess) };
}

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

/** Stavkaning qisqa matni: "50 000 so'm / o'quvchi" */
export function rateSummary(rate: Pick<RateLike, 'type' | 'amount' | 'percent'>): string {
  switch (rate.type) {
    case 'PER_STUDENT':
      return `${fmt(rate.amount)} so'm / o'quvchi`;
    case 'PER_ATTENDANCE':
      return `${fmt(rate.amount)} so'm / davomat`;
    case 'REVENUE_PERCENT':
      return `${rate.percent ?? 0}% tushumdan`;
    case 'FIXED_MONTHLY':
      return `${fmt(rate.amount)} so'm / oy`;
    default:
      return '—';
  }
}

/** Oraliq matni: "5–10 o'quvchi", "10+ o'quvchi", "" */
export function rangeSummary(rate: Pick<RateLike, 'minStudents' | 'maxStudents'>): string {
  const { minStudents: a, maxStudents: b } = rate;
  if (a == null && b == null) return '';
  if (a != null && b != null) return `${a}–${b} o'quvchi`;
  if (a != null) return `${a}+ o'quvchi`;
  return `${b} tagacha o'quvchi`;
}

// ---------------------------------------------------------------------------
// Kiruvchi ma'lumotni tekshirish
// ---------------------------------------------------------------------------

export interface RateInputData {
  type: SalaryRateType;
  amount: number;
  percent: number | null;
  groupId: string | null;
  courseId: string | null;
  minStudents: number | null;
  maxStudents: number | null;
  validFrom: string;
  validTo: string | null;
  note: string | null;
}

export type RateParse = { ok: true; data: RateInputData } | { ok: false; error: string };

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

function optInt(v: unknown): number | null | undefined {
  if (blank(v)) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_GROUP_SIZE) return undefined;
  return n;
}

function optId(v: unknown): string | null {
  return blank(v) ? null : String(v).trim().slice(0, 64);
}

/** Stavka formasini tekshiradi va tozalaydi (bazadagi bog'lanishlar alohida tekshiriladi) */
export function parseRateInput(body: Record<string, unknown>): RateParse {
  const type = body.type;
  if (!isSalaryRateType(type)) return { ok: false, error: "Stavka turini tanlang" };

  const validFrom = body.validFrom;
  if (!isMonth(validFrom)) return { ok: false, error: "Qaysi oydan amal qilishini kiriting (YYYY-MM)" };
  let validTo: string | null = null;
  if (!blank(body.validTo)) {
    if (!isMonth(body.validTo)) return { ok: false, error: "Tugash oyi noto'g'ri (YYYY-MM)" };
    validTo = body.validTo;
    if (validTo < validFrom) return { ok: false, error: "Tugash oyi boshlanish oyidan oldin bo'lmasin" };
  }

  let amount = 0;
  let percent: number | null = null;
  if (type === 'REVENUE_PERCENT') {
    const p = Number(String(body.percent ?? '').replace(',', '.'));
    if (blank(body.percent) || !Number.isFinite(p) || p <= 0 || p > 100) {
      return { ok: false, error: "Foizni 0 dan katta, 100 dan oshmagan qilib kiriting" };
    }
    percent = Math.round(p * 100) / 100;
  } else {
    const a = Number(body.amount);
    if (blank(body.amount) || !Number.isFinite(a) || Math.round(a) <= 0 || Math.round(a) > MAX_SALARY_MONEY) {
      return { ok: false, error: "Summani to'g'ri kiriting (0 dan katta)" };
    }
    amount = Math.round(a);
  }

  const note = blank(body.note) ? null : String(body.note).trim().slice(0, 500);

  if (type === 'FIXED_MONTHLY') {
    return {
      ok: true,
      data: {
        type,
        amount,
        percent: null,
        groupId: null,
        courseId: null,
        minStudents: null,
        maxStudents: null,
        validFrom,
        validTo,
        note,
      },
    };
  }

  const groupId = optId(body.groupId);
  const courseId = groupId ? null : optId(body.courseId);
  const minStudents = optInt(body.minStudents);
  const maxStudents = optInt(body.maxStudents);
  if (minStudents === undefined || maxStudents === undefined) {
    return { ok: false, error: "O'quvchilar soni oralig'ini butun son bilan kiriting" };
  }
  if (minStudents != null && maxStudents != null && minStudents > maxStudents) {
    return { ok: false, error: "Oraliq: \"dan\" qiymati \"gacha\" qiymatidan katta bo'lmasin" };
  }

  return {
    ok: true,
    data: { type, amount, percent, groupId, courseId, minStudents, maxStudents, validFrom, validTo, note },
  };
}

/** Ikki stavka bir xil shartlimi (takror qo'shishdan himoya) */
export function sameRateTerms(a: RateInputData | RateLike, b: RateInputData | RateLike): boolean {
  return (
    a.type === b.type &&
    a.amount === b.amount &&
    (a.percent ?? null) === (b.percent ?? null) &&
    (a.groupId ?? null) === (b.groupId ?? null) &&
    (a.courseId ?? null) === (b.courseId ?? null) &&
    (a.minStudents ?? null) === (b.minStudents ?? null) &&
    (a.maxStudents ?? null) === (b.maxStudents ?? null) &&
    a.validFrom === b.validFrom
  );
}

/**
 * Arxivlash: stavka shu oydan boshlab qo'llanilmaydi, oldingi oylar hisobi o'zgarmaydi.
 * validTo = (joriy oy − 1), agar mavjud validTo bundan oldin bo'lmasa.
 */
export function archivedValidTo(current: string | null, currentMonth: string): string {
  const prev = shiftMonth(currentMonth, -1);
  if (current && current < prev) return current;
  return prev;
}
