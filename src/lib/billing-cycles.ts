/**
 * Kengaytirilgan hisoblash (Phase 5) uchun SOF funksiyalar (bazaga murojaat yo'q, `@/` importlari yo'q).
 *
 * - Hisoblash davrlari: kalendar oy (mavjud, o'zgarmagan), bir necha oy, chorak, yil, har 30 kun, maxsus oraliq (kun).
 * - Davr oynalari (window) o'quvchining guruhga qo'shilgan sanasidan boshlanadi; oylik davrlarda "hisoblash kuni"
 *   (billing day) belgilansa, birinchi to'liq davr shu kundan boshlanadi va oradagi qisqa muddat (stub) alohida hisoblanadi.
 * - Markaz siyosati: birinchi davr (proporsiya / to'liq / tekin), bayram kunlari, uzrli kelmaslik, imtiyozli kunlar.
 *
 * Narx (kursdagi/guruhdagi) bitta HISOBLASH DAVRI uchun narx deb qaraladi; kalendar oyda — bir oy uchun (avvalgidek).
 */
import { addDays, addMonths, isYmd, lessonDaysBetween, monthEnd, round1000 } from './billing.ts';

export const BILLING_CYCLES = ['MONTH', 'MULTI_MONTH', 'QUARTER', 'YEAR', 'DAYS_30', 'CUSTOM_DAYS'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const CYCLE_LABELS: Record<BillingCycle, string> = {
  MONTH: 'Kalendar oy',
  MULTI_MONTH: 'Bir necha oy',
  QUARTER: 'Chorak (3 oy)',
  YEAR: 'Yillik (12 oy)',
  DAYS_30: 'Har 30 kun',
  CUSTOM_DAYS: 'Maxsus oraliq (kun)',
};

export const isBillingCycle = (v: unknown): v is BillingCycle =>
  typeof v === 'string' && (BILLING_CYCLES as readonly string[]).includes(v);

/** Davr sozlamasi: kurs yoki guruhdan olinadi (guruhda belgilangan bo'lsa kursnikini bosadi) */
export interface CycleColumns {
  billingCycle?: string | null;
  cycleLength?: number | null;
  billingDay?: number | null;
}

export interface CycleConfig {
  cycle: BillingCycle;
  /** MULTI_MONTH: oylar soni, CUSTOM_DAYS: kunlar soni; boshqalarda null */
  length: number | null;
  /** Faqat oylik davrlar uchun (1..28); null = qo'shilgan kun */
  billingDay: number | null;
}

export const CALENDAR_MONTH: CycleConfig = { cycle: 'MONTH', length: null, billingDay: null };

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface CycleSpec {
  unit: 'MONTHS' | 'DAYS';
  length: number;
}

/** Kalendar oy uchun null (u eski mantiq bilan hisoblanadi) */
export function cycleSpec(c: CycleConfig): CycleSpec | null {
  switch (c.cycle) {
    case 'MONTH':
      return null;
    case 'MULTI_MONTH':
      return { unit: 'MONTHS', length: c.length ?? 1 };
    case 'QUARTER':
      return { unit: 'MONTHS', length: 3 };
    case 'YEAR':
      return { unit: 'MONTHS', length: 12 };
    case 'DAYS_30':
      return { unit: 'DAYS', length: 30 };
    case 'CUSTOM_DAYS':
      return { unit: 'DAYS', length: c.length ?? 30 };
  }
}

/** Davrning qisqa tavsifi: "Har 3 oy, 5-kuni" */
export function describeCycle(c: CycleConfig): string {
  const spec = cycleSpec(c);
  if (!spec) return CYCLE_LABELS.MONTH;
  const base = spec.unit === 'MONTHS' ? (spec.length === 1 ? 'Har oy' : `Har ${spec.length} oy`) : `Har ${spec.length} kun`;
  return c.billingDay ? `${base}, ${c.billingDay}-kuni` : base;
}

/** Kurs va guruh sozlamalaridan amaldagi davr: guruhda belgilangan bo'lsa u, aks holda kursniki, aks holda kalendar oy */
export function resolveCycle(course: CycleColumns, group: CycleColumns): CycleConfig {
  const src = isBillingCycle(group.billingCycle) ? group : isBillingCycle(course.billingCycle) ? course : null;
  if (!src || !isBillingCycle(src.billingCycle)) return CALENDAR_MONTH;
  const cycle = src.billingCycle;
  const length = cycle === 'MULTI_MONTH' || cycle === 'CUSTOM_DAYS' ? (src.cycleLength ?? null) : null;
  const spec = cycleSpec({ cycle, length, billingDay: null });
  return {
    cycle,
    length,
    billingDay: spec?.unit === 'MONTHS' && src.billingDay ? src.billingDay : null,
  };
}

function intIn(v: unknown, min: number, max: number): number | null | 'bad' {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : 'bad';
}

/** API kirishi: `billingCycle` bo'sh = meros (kursdan yoki kalendar oy) */
export function parseCycleInput(
  body: Record<string, unknown>
): ParseResult<{ billingCycle: BillingCycle | null; cycleLength: number | null; billingDay: number | null }> {
  const raw = body.billingCycle;
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, data: { billingCycle: null, cycleLength: null, billingDay: null } };
  }
  if (!isBillingCycle(raw)) return { ok: false, error: "Hisoblash davri noto'g'ri" };
  const length = intIn(body.cycleLength, 1, 366);
  const day = intIn(body.billingDay, 1, 28);
  if (length === 'bad') return { ok: false, error: "Davr uzunligini to'g'ri kiriting" };
  if (day === 'bad') return { ok: false, error: "Hisoblash kuni 1 dan 28 gacha bo'lsin" };

  if (raw === 'MULTI_MONTH') {
    if (length === null || length < 1 || length > 24) return { ok: false, error: "Oylar sonini 1 dan 24 gacha kiriting" };
  }
  if (raw === 'CUSTOM_DAYS') {
    if (length === null || length < 1 || length > 366) return { ok: false, error: "Kunlar sonini 1 dan 366 gacha kiriting" };
  }
  const monthly = raw === 'MULTI_MONTH' || raw === 'QUARTER' || raw === 'YEAR';
  if (day !== null && !monthly) {
    return { ok: false, error: "Hisoblash kuni faqat oylik davrlar (bir necha oy, chorak, yil) uchun" };
  }
  return {
    ok: true,
    data: {
      billingCycle: raw,
      cycleLength: raw === 'MULTI_MONTH' || raw === 'CUSTOM_DAYS' ? length : null,
      billingDay: monthly ? day : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Davr oynalari
// ---------------------------------------------------------------------------

export interface CycleWindow {
  /** 0, 1, 2... oddiy davrlar; -1 = qo'shilgan kundan birinchi hisoblash kunigacha bo'lgan qisqa muddat */
  index: number;
  start: string;
  end: string;
  stub: boolean;
}

/** Sanaga `n` oy qo'shadi, kun raqamini `day` da saqlaydi (oy qisqa bo'lsa oxirgi kun) */
export function addMonthsKeepDay(ymd: string, n: number, day = Number(ymd.slice(8, 10))): string {
  const month = addMonths(ymd.slice(0, 7), n);
  const last = Number(monthEnd(month).slice(8, 10));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** `join` dan keyingi (o'sha kun ham kiradi) birinchi `billingDay` sanasi */
export function nextBillingDay(join: string, billingDay: number): string {
  const thisMonth = addMonthsKeepDay(`${join.slice(0, 7)}-01`, 0, billingDay);
  return thisMonth >= join ? thisMonth : addMonthsKeepDay(`${join.slice(0, 7)}-01`, 1, billingDay);
}

function anchorOf(join: string, spec: CycleSpec, billingDay: number | null): string {
  return spec.unit === 'MONTHS' && billingDay ? nextBillingDay(join, billingDay) : join;
}

/** `k` >= 0: oddiy davr; `k` = -1: stub (faqat anchor qo'shilgan kundan keyin bo'lsa) */
export function windowAt(join: string, config: CycleConfig, k: number): CycleWindow | null {
  const spec = cycleSpec(config);
  if (!spec) return null;
  const anchor = anchorOf(join, spec, config.billingDay);
  if (k === -1) {
    return anchor > join ? { index: -1, start: join, end: addDays(anchor, -1), stub: true } : null;
  }
  if (k < 0) return null;
  const anchorDay = Number(anchor.slice(8, 10));
  if (spec.unit === 'MONTHS') {
    const start = addMonthsKeepDay(anchor, k * spec.length, anchorDay);
    const next = addMonthsKeepDay(anchor, (k + 1) * spec.length, anchorDay);
    return { index: k, start, end: addDays(next, -1), stub: false };
  }
  const start = addDays(anchor, k * spec.length);
  return { index: k, start, end: addDays(start, spec.length - 1), stub: false };
}

/**
 * `today` gacha boshlangan va `notBefore` dan oldin tugamagan barcha davrlar (tartib bilan, stub birinchi).
 * `notBefore` — hisoblash boshlangan sana yoki orqaga qaytish chegarasi.
 */
export function dueWindows(join: string, config: CycleConfig, today: string, notBefore: string): CycleWindow[] {
  const spec = cycleSpec(config);
  if (!spec || join > today) return [];
  const out: CycleWindow[] = [];
  const stub = windowAt(join, config, -1);
  if (stub && stub.start <= today && stub.end >= notBefore) out.push(stub);
  for (let k = 0; k < 2000; k++) {
    const w = windowAt(join, config, k)!;
    if (w.start > today) break;
    if (w.end >= notBefore) out.push(w);
  }
  return out;
}

/** Stub uchun solishtirma "to'liq" davr (stubdan keyingi oddiy davr bilan bir xil uzunlikda, oldinga) */
export function referenceWindow(join: string, config: CycleConfig, w: CycleWindow): CycleWindow {
  if (!w.stub) return w;
  return windowAt(join, config, 0)!;
}

// ---------------------------------------------------------------------------
// Summa
// ---------------------------------------------------------------------------

export const FIRST_PERIOD_RULES = ['PRORATE', 'FULL', 'FREE'] as const;
export type FirstPeriodRule = (typeof FIRST_PERIOD_RULES)[number];
export const FIRST_PERIOD_LABELS: Record<FirstPeriodRule, string> = {
  PRORATE: "Dars kunlariga mutanosib (proporsiya)",
  FULL: "To'liq narx",
  FREE: "Birinchi qisqa muddat tekin",
};

export const HOLIDAY_RULES = ['BILL', 'SKIP'] as const;
export type HolidayRule = (typeof HOLIDAY_RULES)[number];
export const HOLIDAY_RULE_LABELS: Record<HolidayRule, string> = {
  BILL: "Bayram kunlari dars kuni sifatida hisoblanadi",
  SKIP: "Bayram kunlari hisobdan chiqariladi",
};

/** [from, to] oralig'idagi dars kunlari; bayram qoidasi SKIP bo'lsa `holidays` chiqarib tashlanadi */
export function countedLessonDays(
  from: string,
  to: string,
  weekdays: Iterable<number>,
  holidays?: ReadonlySet<string> | null
): string[] {
  const days = lessonDaysBetween(from, to, weekdays);
  return holidays && holidays.size > 0 ? days.filter((d) => !holidays.has(d)) : days;
}

export interface CycleAmount {
  amount: number;
  /** To'liq solishtirma davrdagi dars kunlari (narx shunga nisbatan bo'linadi) */
  unitCount: number;
  /** Hisob qamragan dars kunlari */
  lessons: number;
  full: boolean;
  /** Birinchi qisqa muddat tekin deb belgilangan */
  free: boolean;
}

/**
 * Bitta davr oynasi uchun summa. Oddiy davr — to'liq narx. Stub (yoki qo'shilgan kundan keyin boshlangan davr) —
 * `firstPeriod` qoidasiga ko'ra: PRORATE (dars kunlariga mutanosib, 1000 ga yaxlitlanadi), FULL, FREE.
 */
export function cycleAmount(
  price: number,
  join: string,
  config: CycleConfig,
  w: CycleWindow,
  weekdays: Iterable<number>,
  opts: { firstPeriod: FirstPeriodRule; holidays?: ReadonlySet<string> | null }
): CycleAmount {
  const days = [...weekdays];
  const ref = referenceWindow(join, config, w);
  const unitCount = countedLessonDays(ref.start, ref.end, days, opts.holidays).length;
  const lessons = countedLessonDays(w.start, w.end, days, opts.holidays).length;
  if (!w.stub) return { amount: price, unitCount, lessons, full: true, free: false };
  if (opts.firstPeriod === 'FREE') return { amount: 0, unitCount, lessons, full: false, free: true };
  if (opts.firstPeriod === 'FULL' || unitCount === 0 || lessons >= unitCount) {
    return { amount: price, unitCount, lessons, full: opts.firstPeriod === 'FULL' || lessons >= unitCount, free: false };
  }
  return { amount: round1000((price * lessons) / unitCount), unitCount, lessons, full: false, free: false };
}

/**
 * Kalendar oy uchun birinchi qisqa oy qoidasi. PRORATE — mavjud `proratedMonthly` natijasi o'zgarmaydi;
 * FULL — to'liq narx; FREE — 0 (hisob yozilmaydi).
 */
export function applyFirstPeriodToMonth(
  prorated: { amount: number; full: boolean },
  price: number,
  rule: FirstPeriodRule
): { amount: number; free: boolean } {
  if (prorated.full) return { amount: prorated.amount, free: false };
  if (rule === 'FULL') return { amount: price, free: false };
  if (rule === 'FREE') return { amount: 0, free: true };
  return { amount: prorated.amount, free: false };
}

// ---------------------------------------------------------------------------
// Markaz siyosati
// ---------------------------------------------------------------------------

export interface BillingPolicy {
  firstPeriod: FirstPeriodRule;
  holidayRule: HolidayRule;
  /** Uzrli kelmagan darslar darsbay/paketda hisoblanadimi */
  excusedBilled: boolean;
  /** To'lov muddatigacha imtiyozli kunlar (davr boshidan boshlab) */
  graceDays: number;
}

export const DEFAULT_POLICY: BillingPolicy = {
  firstPeriod: 'PRORATE',
  holidayRule: 'BILL',
  excusedBilled: false,
  graceDays: 0,
};

export const MAX_GRACE_DAYS = 60;

/** Bazadagi JSON'ni o'qish: noto'g'ri qiymatlar standartga qaytadi (hech qachon xato bermaydi) */
export function readPolicy(raw: unknown): BillingPolicy {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const grace = Number(o.graceDays);
  return {
    firstPeriod: (FIRST_PERIOD_RULES as readonly string[]).includes(o.firstPeriod as string)
      ? (o.firstPeriod as FirstPeriodRule)
      : DEFAULT_POLICY.firstPeriod,
    holidayRule: (HOLIDAY_RULES as readonly string[]).includes(o.holidayRule as string)
      ? (o.holidayRule as HolidayRule)
      : DEFAULT_POLICY.holidayRule,
    excusedBilled: typeof o.excusedBilled === 'boolean' ? o.excusedBilled : DEFAULT_POLICY.excusedBilled,
    graceDays:
      Number.isInteger(grace) && grace >= 0 && grace <= MAX_GRACE_DAYS ? grace : DEFAULT_POLICY.graceDays,
  };
}

/** API kirishi: faqat yuborilgan maydonlar o'zgaradi, qolganlari `current` dan olinadi */
export function parsePolicyInput(body: Record<string, unknown>, current: BillingPolicy): ParseResult<BillingPolicy> {
  const next = { ...current };
  if (body.firstPeriod !== undefined) {
    if (!(FIRST_PERIOD_RULES as readonly string[]).includes(body.firstPeriod as string)) {
      return { ok: false, error: "Birinchi davr qoidasi noto'g'ri" };
    }
    next.firstPeriod = body.firstPeriod as FirstPeriodRule;
  }
  if (body.holidayRule !== undefined) {
    if (!(HOLIDAY_RULES as readonly string[]).includes(body.holidayRule as string)) {
      return { ok: false, error: "Bayram qoidasi noto'g'ri" };
    }
    next.holidayRule = body.holidayRule as HolidayRule;
  }
  if (body.excusedBilled !== undefined) {
    if (typeof body.excusedBilled !== 'boolean') return { ok: false, error: "Uzrli kelmaslik qoidasi noto'g'ri" };
    next.excusedBilled = body.excusedBilled;
  }
  if (body.graceDays !== undefined) {
    const n = Number(body.graceDays);
    if (!Number.isInteger(n) || n < 0 || n > MAX_GRACE_DAYS) {
      return { ok: false, error: `Imtiyozli kunlar 0 dan ${MAX_GRACE_DAYS} gacha bo'lsin` };
    }
    next.graceDays = n;
  }
  return { ok: true, data: next };
}

/** To'lov muddati: davr boshi + imtiyozli kunlar */
export function dueDate(periodStart: string, graceDays: number): string {
  return isYmd(periodStart) ? addDays(periodStart, Math.max(0, graceDays)) : periodStart;
}

/** Davomat bo'yicha hisoblanadimi (darsbay/paket): uzrli kelmaslik alohida qoida bilan */
export function shouldBillAttendanceWithRules(
  status: string,
  rules: { billAbsent: boolean; excused: boolean; excusedBilled: boolean }
): boolean {
  if (status === 'PRESENT' || status === 'LATE') return true;
  if (status !== 'ABSENT') return false;
  if (rules.excused) return rules.excusedBilled;
  return rules.billAbsent;
}

export const chargeKeyCycle = (enrollmentId: string, startYmd: string) => `C:${enrollmentId}:${startYmd}`;
