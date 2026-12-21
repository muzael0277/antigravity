/**
 * Phase 9 — Tahlil markazi: sof qoidalar (bazaga murojaat yo'q, `@/` importlari yo'q).
 *
 * - Davr tanlash va taqqoslash davri (Asia/Tashkent kunlari, YYYY-MM-DD).
 * - Metrikalar reyestri: har bir ko'rsatkichning aniq ta'rifi (o'zbekcha), turi va yo'nalishi.
 * - Metrika qiymati HAR DOIM drill ro'yxat qatorlaridan hisoblanadi (`reduceRows`):
 *   shu tufayli KPI soni va ro'yxat jami bir-biridan farq qila olmaydi.
 * - Tab ruxsatlari (`tabAccess`): UI yashirishi yetarli emas, server ham shu qoida bilan tekshiradi.
 */
import { addDays, eachDate, isYmd, weekdayOf } from './group-schedule.ts';

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Davr
// ---------------------------------------------------------------------------

export const MAX_RANGE_DAYS = 400;
export const RANGE_PRESETS = ['today', '7d', 'month', 'last_month', 'quarter', 'custom'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const PRESET_LABELS: Record<RangePreset, string> = {
  today: 'Bugun',
  '7d': 'Oxirgi 7 kun',
  month: 'Shu oy',
  last_month: "O'tgan oy",
  quarter: 'Shu chorak',
  custom: 'Maxsus oraliq',
};

export interface DateRange {
  from: string;
  to: string;
}

export const daysInRange = (r: DateRange): number => eachDate(r.from, r.to, MAX_RANGE_DAYS + 5).length;

function monthBoundsOf(ymd: string): DateRange {
  const from = `${ymd.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 1));
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

/**
 * Davrni hal qiladi. `today` — Toshkent bo'yicha bugungi sana.
 * "Shu oy" va "Shu chorak" bugungacha emas, to'liq oy/chorak (kelajak kunlar ma'lumotsiz bo'ladi).
 */
export function resolveRange(
  input: { preset?: string | null; from?: string | null; to?: string | null },
  today: string
): Parsed<{ preset: RangePreset; range: DateRange }> {
  const preset = (input.preset ?? 'month') as RangePreset;
  if (!RANGE_PRESETS.includes(preset)) return { ok: false, error: "Davr noto'g'ri" };
  let range: DateRange;
  switch (preset) {
    case 'today':
      range = { from: today, to: today };
      break;
    case '7d':
      range = { from: addDays(today, -6), to: today };
      break;
    case 'month':
      range = monthBoundsOf(today);
      break;
    case 'last_month':
      range = monthBoundsOf(addDays(`${today.slice(0, 7)}-01`, -1));
      break;
    case 'quarter': {
      const m = Number(today.slice(5, 7));
      const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
      const from = `${today.slice(0, 4)}-${String(qStartMonth).padStart(2, '0')}-01`;
      const endMonthStart = new Date(Date.UTC(Number(today.slice(0, 4)), qStartMonth + 2, 1));
      range = { from, to: addDays(endMonthStart.toISOString().slice(0, 10), -1) };
      break;
    }
    case 'custom': {
      if (!isYmd(input.from) || !isYmd(input.to)) return { ok: false, error: "Sana formati YYYY-MM-DD bo'lishi kerak" };
      range = { from: input.from, to: input.to };
      break;
    }
  }
  if (range.from > range.to) return { ok: false, error: "Boshlanish sanasi tugashdan keyin bo'lmasin" };
  if (daysInRange(range) > MAX_RANGE_DAYS) return { ok: false, error: `Davr ${MAX_RANGE_DAYS} kundan oshmasin` };
  return { ok: true, data: { preset, range } };
}

/** Taqqoslash davri: aynan shu uzunlikdagi, darhol oldingi davr */
export function previousRange(r: DateRange): DateRange {
  const n = daysInRange(r);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

/** Toshkent (UTC+5) kunlari → [start, end) UTC Date. `to` kuni to'liq kiradi. */
export function rangeToUtc(r: DateRange): { start: Date; end: Date } {
  return {
    start: new Date(`${r.from}T00:00:00+05:00`),
    end: new Date(new Date(`${addDays(r.to, 1)}T00:00:00+05:00`).getTime()),
  };
}

// ---------------------------------------------------------------------------
// Hisoblar
// ---------------------------------------------------------------------------

/** Foiz (1 xona). Bo'luvchi 0 bo'lsa null: foiz uydirilmaydi. */
export function pct(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}

export interface Delta {
  abs: number;
  pct: number | null;
}

/** Taqqoslash: ikkalasi ham son bo'lsa. Oldingi qiymat 0 bo'lsa foiz null (cheksiz o'sish uydirilmaydi). */
export function delta(value: number | null, previous: number | null): Delta | null {
  if (value === null || previous === null) return null;
  const abs = Math.round((value - previous) * 10) / 10;
  return { abs, pct: previous === 0 ? null : Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10 };
}

/** Davomat foizi: kelgan (PRESENT+LATE) / (kelgan + uzrsiz kelmagan). Uzrli kelmaganlar hisobga olinmaydi. */
export function attendanceCounts(status: string, excused: boolean): { num: number; den: number } {
  if (status === 'PRESENT' || status === 'LATE') return { num: 1, den: 1 };
  if (status === 'ABSENT') return excused ? { num: 0, den: 0 } : { num: 0, den: 1 };
  return { num: 0, den: 0 };
}

/** Xona bandligi uchun kunlik ish oynasi: 08:00–20:00 (720 daqiqa), yakshanbasiz */
export const ROOM_DAY_MINUTES = 12 * 60;

export function roomAvailableMinutes(roomCount: number, range: DateRange): number {
  const days = eachDate(range.from, range.to, MAX_RANGE_DAYS + 5).filter((d) => weekdayOf(d) !== 7).length;
  return roomCount * days * ROOM_DAY_MINUTES;
}

export function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

/** Tez-tez kelmaydigan: davrda uzrsiz kelmagan darslar soni shu chegaradan kam bo'lmasa */
export const FREQUENT_ABSENT_THRESHOLD = 3;

/** Sof pul oqimi = o'qish to'lovlari + boshqa daromad − qaytarishlar − xarajatlar − ish haqi */
export function netCashFlow(p: {
  payments: number;
  otherIncome: number;
  refunds: number;
  expenses: number;
  payroll: number;
}): number {
  return p.payments + p.otherIncome - p.refunds - p.expenses - p.payroll;
}

// ---------------------------------------------------------------------------
// Qatorlar va metrika qiymati
// ---------------------------------------------------------------------------

/** Drill ro'yxat qatori. Metrika qiymati faqat shu maydonlardan olinadi. */
export interface AnalyticsRow {
  id: string;
  title: string;
  sub?: string | null;
  date?: string | null;
  /** Pul (so'm). Ishorali bo'lishi mumkin (sof pul oqimi) */
  amount?: number | null;
  /** O'rtacha hisoblanadigan metrikalar uchun son (ball, foiz) */
  value?: number | null;
  /** Nisbat metrikalar uchun: surat va maxraj hissasi */
  num?: number;
  den?: number;
  /** Qo'shimcha o'lchamlar (breakdown filtri uchun) */
  dims?: Record<string, string | null>;
  href?: string | null;
}

export type MetricKind = 'count' | 'sum' | 'ratio' | 'avg';
export type MetricUnit = 'count' | 'money' | 'percent' | 'score';

export interface MetricDef {
  key: string;
  tab: AnalyticsTab;
  label: string;
  /** Aniq ta'rif (o'zbekcha) */
  definition: string;
  kind: MetricKind;
  unit: MetricUnit;
  /** Ko'rsatkich o'sishi yaxshimi: 'up' yaxshi, 'down' yomon (masalan qarz) */
  good: 'up' | 'down' | 'neutral';
  /** Joriy holat (davrga bog'liq emas): oldingi davr tarixi saqlanmaydi */
  snapshot?: boolean;
}

export interface Reduced {
  value: number | null;
  count: number;
  sum: number;
  num: number;
  den: number;
}

/** Metrika qiymatini qatorlardan hisoblaydi (yagona yo'l: KPI = ro'yxat). */
export function reduceRows(kind: MetricKind, rows: readonly AnalyticsRow[]): Reduced {
  let sum = 0;
  let num = 0;
  let den = 0;
  let vSum = 0;
  let vCount = 0;
  for (const r of rows) {
    sum += r.amount ?? 0;
    num += r.num ?? 0;
    den += r.den ?? 0;
    if (typeof r.value === 'number') {
      vSum += r.value;
      vCount++;
    }
  }
  let value: number | null;
  switch (kind) {
    case 'count':
      value = rows.length;
      break;
    case 'sum':
      value = sum;
      break;
    case 'ratio':
      value = pct(num, den);
      break;
    case 'avg':
      value = vCount > 0 ? Math.round((vSum / vCount) * 10) / 10 : null;
      break;
  }
  return { value, count: rows.length, sum, num, den };
}

// ---------------------------------------------------------------------------
// Tablar va ruxsatlar
// ---------------------------------------------------------------------------

export const ANALYTICS_TABS = ['overview', 'finance', 'sales', 'education', 'schedule', 'staff'] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];
export const isAnalyticsTab = (v: unknown): v is AnalyticsTab => ANALYTICS_TABS.includes(v as AnalyticsTab);

export const TAB_LABELS: Record<AnalyticsTab, string> = {
  overview: "Umumiy ko'rinish",
  finance: 'Moliya',
  sales: 'Sotuv',
  education: "Ta'lim",
  schedule: 'Jadval',
  staff: 'Xodimlar samaradorligi',
};

/** Tab uchun kerakli huquqlardan kamida bittasi (section:action) */
export const TAB_PERMISSIONS: Record<AnalyticsTab, readonly [string, string][]> = {
  overview: [['students', 'view']],
  finance: [['finance', 'view']],
  sales: [['leads', 'view']],
  education: [
    ['attendance', 'view'],
    ['groups', 'view'],
  ],
  schedule: [['groups', 'view']],
  staff: [['kpi', 'view']],
};

/** Tahlil markazi xodimlar uchun: o'qituvchi va portal rollari o'z sahifasida qoladi */
export const ANALYTICS_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'] as const;
export const roleHasAnalytics = (role: string): boolean => (ANALYTICS_ROLES as readonly string[]).includes(role);

/** `has(section, action)` — foydalanuvchining huquq tekshiruvi. Qaytaradi: ko'rinadigan tablar. */
export function tabAccess(role: string, has: (section: string, action: string) => boolean): AnalyticsTab[] {
  if (!roleHasAnalytics(role)) return [];
  return ANALYTICS_TABS.filter((t) => TAB_PERMISSIONS[t].some(([s, a]) => has(s, a)));
}

// ---------------------------------------------------------------------------
// Grafik: kun/hafta/oy bo'yicha guruhlash
// ---------------------------------------------------------------------------

export type Granularity = 'day' | 'week' | 'month';

export function pickGranularity(days: number): Granularity {
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

export function bucketKey(ymd: string, g: Granularity): string {
  if (g === 'day') return ymd;
  if (g === 'month') return ymd.slice(0, 7);
  return addDays(ymd, 1 - weekdayOf(ymd)); // hafta boshi (dushanba)
}

export interface SeriesPoint {
  key: string;
  amount: number;
  num: number;
  den: number;
  count: number;
}

/** Qatorlarni sana bo'yicha guruhlaydi (sanasiz qatorlar tashlanadi). Yig'indi qatorlar yig'indisiga teng. */
export function bucketize(rows: readonly AnalyticsRow[], g: Granularity): SeriesPoint[] {
  const m = new Map<string, SeriesPoint>();
  for (const r of rows) {
    if (!r.date) continue;
    const k = bucketKey(r.date, g);
    const p = m.get(k) ?? { key: k, amount: 0, num: 0, den: 0, count: 0 };
    p.amount += r.amount ?? 0;
    p.num += r.num ?? 0;
    p.den += r.den ?? 0;
    p.count += 1;
    m.set(k, p);
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}

// ---------------------------------------------------------------------------
// Metrikalar reyestri
// ---------------------------------------------------------------------------

const M = (d: MetricDef): MetricDef => d;

export const METRICS: readonly MetricDef[] = [
  // --- Umumiy ko'rinish ---
  M({ key: 'active_students', tab: 'overview', label: 'Faol o\'quvchilar', definition: "Hozirgi holat: statusi \"O'qiydi\" (ACTIVE) va hisobi faol o'quvchilar soni.", kind: 'count', unit: 'count', good: 'up', snapshot: true }),
  M({ key: 'no_group_students', tab: 'overview', label: "Guruhsiz o'quvchilar", definition: "Hozirgi holat: faol o'quvchilardan hech bir guruhga a'zo bo'lmaganlar.", kind: 'count', unit: 'count', good: 'down', snapshot: true }),
  M({ key: 'trial_students', tab: 'overview', label: "Sinov o'quvchilari", definition: "Tanlangan davrda sinov darsi rejalashtirilgan va bekor qilinmagan lidlar (sinov yozuvlari soni).", kind: 'count', unit: 'count', good: 'up' }),
  M({ key: 'frozen_subscriptions', tab: 'overview', label: 'Muzlatilgan obunalar', definition: "Hozirgi holat: bugun amal qilayotgan (bekor qilinmagan) guruhdagi muzlatishlar soni.", kind: 'count', unit: 'count', good: 'down', snapshot: true }),
  M({ key: 'active_groups', tab: 'overview', label: 'Faol guruhlar', definition: "Hozirgi holat: faol (isActive) va akademik holati \"Faol\" bo'lgan guruhlar.", kind: 'count', unit: 'count', good: 'up', snapshot: true }),
  M({ key: 'new_students', tab: 'overview', label: "Yangi o'quvchilar", definition: "Davrda ro'yxatdan o'tgan o'quvchilar (\"ro'yxatga olingan sana\", u bo'lmasa hisob yaratilgan sana).", kind: 'count', unit: 'count', good: 'up' }),
  M({ key: 'departed_students', tab: 'overview', label: "Ketgan o'quvchilar", definition: "Davrda holati \"Bitirgan\" yoki \"Arxivlangan\"ga o'zgargan o'quvchilar. Faqat oxirgi holat o'zgarishi sanasi saqlanadi (to'liq tarix yo'q).", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'debtors', tab: 'overview', label: 'Qarzdorlar', definition: "Hozirgi holat: balansi manfiy o'quvchilar (Qarzdorlar sahifasi bilan bir xil manba).", kind: 'count', unit: 'count', good: 'down', snapshot: true }),
  M({ key: 'attendance_rate', tab: 'overview', label: 'Davomat foizi', definition: "Davrdagi darslar: kelgan (keldi + kechikdi) / (kelgan + uzrsiz kelmagan). Uzrli kelmaganlar hisobga olinmaydi.", kind: 'ratio', unit: 'percent', good: 'up' }),
  M({ key: 'room_occupancy', tab: 'overview', label: 'Xona bandligi', definition: "Rejalashtirilgan dars daqiqalari / xonalarning mavjud daqiqalari (kuniga 08:00–20:00, yakshanbasiz). Bekor qilingan va bayram darslari hisobga olinmaydi.", kind: 'ratio', unit: 'percent', good: 'up' }),
  // --- Moliya ---
  M({ key: 'cash_payments', tab: 'finance', label: "Haqiqiy to'lovlar", definition: "Davrda qabul qilingan o'qish to'lovlari (bekor qilinmagan; chegirma pul emas, kirmaydi).", kind: 'sum', unit: 'money', good: 'up' }),
  M({ key: 'charges', tab: 'finance', label: 'Hisoblangan summa', definition: "Davrga tegishli faol hisoblar (xizmat davri boshi bo'yicha). To'lovlar bilan aralashtirilmaydi.", kind: 'sum', unit: 'money', good: 'neutral' }),
  M({ key: 'other_income', tab: 'finance', label: 'Boshqa daromad', definition: "Davrda qabul qilingan o'qish bo'lmagan to'lovlar (ro'yxatdan o'tish, kitob, imtihon, boshqa).", kind: 'sum', unit: 'money', good: 'up' }),
  M({ key: 'expenses', tab: 'finance', label: 'Xarajatlar', definition: "Davrda to'langan xarajatlar (ish haqidan tashqari).", kind: 'sum', unit: 'money', good: 'down' }),
  M({ key: 'refunds', tab: 'finance', label: 'Qaytarishlar', definition: "Davrda mijozlarga qaytarilgan pul (to'lov qaytarishlari, qaytarilgan sanasi bo'yicha).", kind: 'sum', unit: 'money', good: 'down' }),
  M({ key: 'outstanding_debt', tab: 'finance', label: 'Umumiy qarz', definition: "Hozirgi holat: barcha qarzdor o'quvchilarning jami qarzi (Qarzdorlar sahifasi bilan bir xil).", kind: 'sum', unit: 'money', good: 'down', snapshot: true }),
  M({ key: 'payroll', tab: 'finance', label: 'Ish haqi', definition: "Davrda to'langan ish haqi xarajatlari (to'langan sana bo'yicha).", kind: 'sum', unit: 'money', good: 'down' }),
  M({ key: 'net_cash_flow', tab: 'finance', label: 'Sof pul oqimi', definition: "O'qish to'lovlari + boshqa daromad − qaytarishlar − xarajatlar − ish haqi (kassa asosida).", kind: 'sum', unit: 'money', good: 'up' }),
  // --- Sotuv ---
  M({ key: 'leads_new', tab: 'sales', label: 'Yangi lidlar', definition: "Davrda yaratilgan (arxivlanmagan) lidlar.", kind: 'count', unit: 'count', good: 'up' }),
  M({ key: 'leads_enrolled', tab: 'sales', label: "O'quvchiga aylangan lidlar", definition: "Davrda yaratilgan lidlardan hozir \"Yozildi\" holatidagilar (guruh kohortasi).", kind: 'count', unit: 'count', good: 'up' }),
  M({ key: 'lead_conversion', tab: 'sales', label: 'Lid konversiyasi', definition: "Davrda yaratilgan lidlardan o'quvchiga aylanganlar ulushi.", kind: 'ratio', unit: 'percent', good: 'up' }),
  M({ key: 'leads_lost', tab: 'sales', label: "Yo'qotilgan lidlar", definition: "Davrda yaratilgan lidlardan hozir \"Rad etildi\" holatidagilar.", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'trial_conversion', tab: 'sales', label: 'Sinov konversiyasi', definition: "Davrda o'tkazilgan (qatnashilgan) sinovlardan o'quvchiga aylanganlar ulushi.", kind: 'ratio', unit: 'percent', good: 'up' }),
  // --- Ta'lim ---
  M({ key: 'attendance_records', tab: 'education', label: 'Davomat foizi', definition: "Davrdagi darslar: kelgan (keldi + kechikdi) / (kelgan + uzrsiz kelmagan). Uzrli kelmaganlar hisobga olinmaydi.", kind: 'ratio', unit: 'percent', good: 'up' }),
  M({ key: 'missing_attendance', tab: 'education', label: 'Davomat belgilanmagan darslar', definition: "Davrdagi o'tib ketgan, jadvalda bor, lekin davomat yozuvi yo'q darslar.", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'frequent_absent', tab: 'education', label: "Tez-tez kelmaydiganlar", definition: `Davrda ${FREQUENT_ABSENT_THRESHOLD} va undan ko'p marta uzrsiz kelmagan o'quvchilar.`, kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'grade_avg', tab: 'education', label: "O'rtacha baho", definition: "Davrda baholangan topshiriqlarning o'rtacha bali (1–10).", kind: 'avg', unit: 'score', good: 'up' }),
  M({ key: 'exam_pass_rate', tab: 'education', label: "Test/imtihondan o'tish", definition: "Davrda yakunlangan onlayn test urinishlaridan o'tish chegarasidan o'tganlar ulushi (chegara belgilangan testlar).", kind: 'ratio', unit: 'percent', good: 'up' }),
  M({ key: 'exam_avg', tab: 'education', label: "Test o'rtacha natijasi", definition: "Davrda yakunlangan onlayn test urinishlarining o'rtacha foizi.", kind: 'avg', unit: 'percent', good: 'up' }),
  // --- Jadval ---
  M({ key: 'lessons_scheduled', tab: 'schedule', label: 'Rejalashtirilgan darslar', definition: "Davrdagi o'tkaziladigan darslar (bekor qilingan va bayram kunlari hisobga olinmaydi).", kind: 'count', unit: 'count', good: 'neutral' }),
  M({ key: 'lessons_cancelled', tab: 'schedule', label: 'Bekor qilingan darslar', definition: "Davrda istisno bilan bekor qilingan darslar.", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'lessons_moved', tab: 'schedule', label: "Ko'chirilgan darslar", definition: "Davrda boshqa kunga ko'chirilgan darslar.", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'schedule_conflicts', tab: 'schedule', label: "Jadval to'qnashuvlari", definition: "Davrdagi o'qituvchi/xona/guruh/o'quvchi to'qnashuvlari soni.", kind: 'count', unit: 'count', good: 'down' }),
  M({ key: 'room_load', tab: 'schedule', label: 'Xona bandligi', definition: "Rejalashtirilgan dars daqiqalari / xonalarning mavjud daqiqalari (kuniga 08:00–20:00, yakshanbasiz).", kind: 'ratio', unit: 'percent', good: 'up' }),
  // --- Xodimlar ---
  M({ key: 'staff_payments', tab: 'staff', label: "Qabul qilingan to'lovlar", definition: "Davrda xodimlar (kassirlar) kiritgan bekor qilinmagan to'lovlar soni va summasi.", kind: 'sum', unit: 'money', good: 'up' }),
  M({ key: 'kpi_scores', tab: 'staff', label: "O'rtacha KPI bali", definition: "Davrga tushgan oylar uchun xodimlarga qo'yilgan KPI ballarining o'rtachasi (0–100).", kind: 'avg', unit: 'score', good: 'up' }),
];

export const METRIC_BY_KEY: ReadonlyMap<string, MetricDef> = new Map(METRICS.map((m) => [m.key, m]));
export const metricsOfTab = (tab: AnalyticsTab): MetricDef[] => METRICS.filter((m) => m.tab === tab);

/** Bir drill kaliti uchun qo'shimcha filtr (breakdown qatori bosilganda): `dim=value` */
export function parseDrillFilter(dim: string | null, value: string | null): Parsed<{ dim: string; value: string } | null> {
  if (!dim && !value) return { ok: true, data: null };
  if (!dim || value === null) return { ok: false, error: "Filtr noto'g'ri" };
  if (!/^[a-zA-Z]{1,20}$/.test(dim) || value.length > 80) return { ok: false, error: "Filtr noto'g'ri" };
  return { ok: true, data: { dim, value } };
}

export const DRILL_PAGE_SIZE = 100;
export function parsePage(v: string | null): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : 0;
}
