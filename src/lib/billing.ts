/**
 * O'quvchi balansi va avtomatik hisoblash uchun SOF funksiyalar (bazaga murojaat yo'q).
 * Serverda ham, `node --test` da ham ishlaydi, shuning uchun bu faylda `@/` importlari yo'q.
 *
 * Model (EduSys uslubida):
 *   balans = to'lovlar (summa + chegirma - qaytarilgan) - (faol hisoblar - hisobdan qaytarilganlar)
 *   manfiy balans = qarzdor.
 *
 * Sanalar "YYYY-MM-DD" satri (Toshkent vaqti), oylar "YYYY-MM".
 * Hafta kunlari ISO: 1 = Dushanba ... 7 = Yakshanba (src/lib/schedule.ts `parseDays` bilan bir xil).
 */

export type PricingType = 'MONTHLY' | 'PER_LESSON' | 'PACKAGE';
export const PRICING_TYPES: PricingType[] = ['MONTHLY', 'PER_LESSON', 'PACKAGE'];

export const PRICING_LABELS: Record<PricingType, string> = {
  MONTHLY: 'Oylik',
  PER_LESSON: 'Har bir dars uchun',
  PACKAGE: 'Paket (N ta dars)',
};

export const CHARGE_KIND_LABELS: Record<string, string> = {
  MONTHLY: 'Oylik',
  PERIOD: 'Davr (bir necha oy / kun)',
  LESSON: 'Dars',
  PACKAGE: 'Paket',
  MANUAL: "Qo'lda yechilgan",
  OPENING: 'Eski qarz',
};

export const CHARGE_SOURCE_LABELS: Record<string, string> = {
  ENROLL: "Guruhga qo'shilganda",
  CRON: 'Avtomatik (har kuni)',
  BUTTON: 'Hisoblash tugmasi',
  ATTENDANCE: 'Davomat',
  MANUAL: "Qo'lda",
  IMPORT: "Excel'dan yuklangan",
};

export const REFUND_REASON_LABELS: Record<string, string> = {
  FREEZE: 'Muzlatish',
  LEAVE: 'Guruhdan chiqish',
};

/**
 * Qarzdor bilan bog'lanish holatlari (Phase 6 kengaytirdi). Bazada oddiy matn: eski qiymatlar (NONE, CALLED, PROMISED,
 * NO_ANSWER, REFUSED) o'zgarmaydi. CALLED endi "Bog'lanildi" (qo'ng'iroq, SMS yoki uchrashuv), REFUSED eski yozuvlar uchun saqlangan.
 */
export const CONTACT_STATUSES = [
  'NONE',
  'NO_ANSWER',
  'CALLED',
  'PROMISED',
  'PARTIAL',
  'POSTPONED',
  'RESOLVED',
  'REFUSED',
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  NONE: "Bog'lanilmagan",
  NO_ANSWER: 'Javob bermadi',
  CALLED: "Bog'lanildi",
  PROMISED: "To'lashga va'da berdi",
  PARTIAL: "Qisman to'langan",
  POSTPONED: "To'lov kechiktirildi",
  RESOLVED: 'Hal qilindi',
  REFUSED: 'Rad etdi',
};

// ---------------------------------------------------------------------------
// Sana yordamchilari
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;

export const isYmd = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

function ymdToUtc(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcToYmd(t: number): string {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(ymd: string, n: number): string {
  return utcToYmd(ymdToUtc(ymd) + n * DAY_MS);
}

/** ISO hafta kuni: 1 = Dushanba ... 7 = Yakshanba */
export function isoWeekday(ymd: string): number {
  const d = new Date(ymdToUtc(ymd)).getUTCDay();
  return d === 0 ? 7 : d;
}

export function monthOf(ymd: string): string {
  return ymd.slice(0, 7);
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return utcToYmd(Date.UTC(y, m, 0));
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** [from, to] oraliqdagi oylar ro'yxati (ikkalasi ham kiradi) */
export function monthsBetween(fromMonth: string, toMonth: string): string[] {
  const out: string[] = [];
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Sana (Date) ning Toshkent (UTC+5) bo'yicha "YYYY-MM-DD" ko'rinishi */
export function tashkentYmd(d: Date): string {
  return utcToYmd(d.getTime() + 5 * 60 * 60 * 1000);
}

/** Toshkent bo'yicha kun boshi (00:00 UTC+5) ni Date sifatida */
export function tashkentDayStart(ymd: string): Date {
  return new Date(ymdToUtc(ymd) - 5 * 60 * 60 * 1000);
}

// ---------------------------------------------------------------------------
// Dars kunlari
// ---------------------------------------------------------------------------

/**
 * [from, to] oraliqdagi guruhning dars kunlari (jadval bo'yicha).
 * Jadval o'qilmasa (bo'sh to'plam), har bir kalendar kuni dars kuni hisoblanadi.
 */
export function lessonDaysBetween(
  from: string,
  to: string,
  weekdays: Iterable<number>
): string[] {
  const set = new Set(weekdays);
  const out: string[] = [];
  if (from > to) return out;
  for (let t = ymdToUtc(from), end = ymdToUtc(to); t <= end; t += DAY_MS) {
    const ymd = utcToYmd(t);
    if (set.size === 0 || set.has(isoWeekday(ymd))) out.push(ymd);
  }
  return out;
}

export function monthLessonDays(month: string, weekdays: Iterable<number>): string[] {
  return lessonDaysBetween(monthStart(month), monthEnd(month), weekdays);
}

/** Bayram kunlarini (qoida SKIP bo'lganda) dars kunlari ro'yxatidan chiqarib tashlaydi */
function withoutHolidays(days: string[], holidays?: ReadonlySet<string> | null): string[] {
  return holidays && holidays.size > 0 ? days.filter((d) => !holidays.has(d)) : days;
}

// ---------------------------------------------------------------------------
// Pul
// ---------------------------------------------------------------------------

/** Eng yaqin 1000 so'mga yaxlitlash */
export function round1000(n: number): number {
  return Math.round(n / 1000) * 1000;
}

/**
 * Oylik narxni oy ichida qo'shilgan o'quvchi uchun proporsional hisoblash:
 *   narx × (qo'shilgan kundan oy oxirigacha dars kunlari) ÷ (oydagi dars kunlari), 1000 ga yaxlitlanadi.
 * Oy boshidan (yoki undan oldin) qo'shilgan bo'lsa, dars sonidan qat'i nazar to'liq narx.
 */
export function proratedMonthly(
  price: number,
  month: string,
  startDate: string,
  weekdays: Iterable<number>,
  holidays?: ReadonlySet<string> | null
): { amount: number; monthDays: number; coveredDays: number; periodStart: string; full: boolean } {
  const first = monthStart(month);
  const last = monthEnd(month);
  const days = withoutHolidays(monthLessonDays(month, weekdays), holidays);
  const monthDays = days.length;
  if (startDate <= first) {
    return { amount: price, monthDays, coveredDays: monthDays, periodStart: first, full: true };
  }
  if (startDate > last) {
    return { amount: 0, monthDays, coveredDays: 0, periodStart: startDate, full: false };
  }
  const covered = days.filter((d) => d >= startDate).length;
  if (monthDays === 0 || covered === monthDays) {
    return { amount: price, monthDays, coveredDays: covered, periodStart: startDate, full: true };
  }
  return {
    amount: round1000((price * covered) / monthDays),
    monthDays,
    coveredDays: covered,
    periodStart: startDate,
    full: false,
  };
}

// ---------------------------------------------------------------------------
// Narx ustuvorligi: shaxsiy narx/chegirma > guruh narxi > kurs narxi
// ---------------------------------------------------------------------------

export interface CoursePricing {
  pricingType: PricingType;
  monthlyFee: number;
  lessonPrice: number | null;
  packagePrice: number | null;
  packageLessons: number | null;
}

export interface GroupPricing {
  pricingType: PricingType | null;
  price: number | null;
  packageLessons: number | null;
}

export interface PersonalPrice {
  id?: string;
  price: number | null;
  discountPercent: number | null;
  discountAmount: number | null;
  validFrom: string;
  validTo: string | null;
  createdAt?: Date | string;
}

export interface ResolvedPricing {
  pricingType: PricingType;
  /** Shaxsiy chegirmasiz asosiy narx */
  basePrice: number;
  /** Amaldagi narx (oy / dars / paket uchun) */
  unitPrice: number;
  /** Paket uchun darslar soni (boshqa turlarda null) */
  packageLessons: number | null;
  source: 'PERSONAL' | 'GROUP' | 'COURSE';
}

/** Kursdagi narx turiga mos narx (guruhda qayta belgilanmagan holat) */
export function coursePriceFor(type: PricingType, c: CoursePricing): number {
  if (type === 'PER_LESSON') return c.lessonPrice ?? 0;
  if (type === 'PACKAGE') return c.packagePrice ?? 0;
  return c.monthlyFee;
}

/** Sana uchun amaldagi shaxsiy narx (eng oxirgi boshlanganini oladi) */
export function pickPersonalPrice<T extends PersonalPrice>(entries: T[], date: string): T | null {
  const valid = entries.filter((e) => e.validFrom <= date && (!e.validTo || e.validTo >= date));
  if (valid.length === 0) return null;
  valid.sort((a, b) => {
    if (a.validFrom !== b.validFrom) return a.validFrom < b.validFrom ? 1 : -1;
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });
  return valid[0];
}

/** Shaxsiy narx/chegirmani asosiy narxga qo'llash (manfiy bo'lmaydi) */
export function applyPersonal(base: number, p: PersonalPrice): number {
  if (p.price !== null && p.price !== undefined) return Math.max(0, Math.round(p.price));
  if (p.discountPercent) {
    const pct = Math.min(100, Math.max(0, p.discountPercent));
    return Math.max(0, Math.round((base * (100 - pct)) / 100));
  }
  if (p.discountAmount) return Math.max(0, base - Math.round(p.discountAmount));
  return base;
}

export function resolvePricing(input: {
  course: CoursePricing;
  group: GroupPricing;
  personal?: PersonalPrice | null;
}): ResolvedPricing {
  const { course, group, personal } = input;
  const pricingType: PricingType = group.pricingType ?? course.pricingType;
  let basePrice: number;
  let source: ResolvedPricing['source'];
  if (group.price !== null && group.price !== undefined) {
    basePrice = group.price;
    source = 'GROUP';
  } else {
    basePrice = coursePriceFor(pricingType, course);
    source = 'COURSE';
  }
  const packageLessons =
    pricingType === 'PACKAGE' ? (group.packageLessons ?? course.packageLessons ?? null) : null;
  let unitPrice = basePrice;
  if (personal) {
    unitPrice = applyPersonal(basePrice, personal);
    source = 'PERSONAL';
  }
  return { pricingType, basePrice, unitPrice, packageLessons, source };
}

// ---------------------------------------------------------------------------
// Takrorlanmas kalitlar (DB unique constraint bilan himoyalanadi)
// ---------------------------------------------------------------------------

export const chargeKeys = {
  /** Oylik hisob: bitta a'zolik (GroupStudent) va oy uchun bitta */
  monthly: (enrollmentId: string, month: string) => `M:${enrollmentId}:${month}`,
  /** Darsbay hisob: o'quvchi + guruh + dars sanasi */
  lesson: (studentId: string, groupId: string, date: string) => `L:${studentId}:${groupId}:${date}`,
  /** Paket hisobi: a'zolik va paket tartib raqami */
  package: (enrollmentId: string, n: number) => `P:${enrollmentId}:${n}`,
  /** Davr hisobi (bir necha oy, chorak, yil, har N kun): a'zolik va davr boshi sanasi */
  cycle: (enrollmentId: string, startYmd: string) => `C:${enrollmentId}:${startYmd}`,
};

export const packagePeriod = (n: number) => `PKG-${n}`;

// ---------------------------------------------------------------------------
// Muzlatish va guruhdan chiqish: qaytariladigan summa
// ---------------------------------------------------------------------------

export interface DateRange {
  fromDate: string;
  toDate: string;
}

export function isFrozen(date: string, freezes: DateRange[]): boolean {
  return freezes.some((f) => f.fromDate <= date && date <= f.toDate);
}

export interface RefundableCharge {
  kind: string;
  amount: number;
  period: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  endDate: string | null;
  unitPrice: number | null;
  unitCount: number | null;
}

export interface RefundTarget {
  FREEZE: { amount: number; lessons: number };
  LEAVE: { amount: number; lessons: number };
}

const ZERO_TARGET = (): RefundTarget => ({
  FREEZE: { amount: 0, lessons: 0 },
  LEAVE: { amount: 0, lessons: 0 },
});

/**
 * Hisob bo'yicha jami qaytarilishi kerak bo'lgan summa (sababi bo'yicha).
 * - Oylik: muzlatilgan dars kunlari va chiqish sanasidan keyingi dars kunlari,
 *   narx × kunlar ÷ oydagi dars kunlari (1000 ga yaxlitlanadi), hisob summasidan oshmaydi.
 * - Dars: dars kuni muzlatilgan yoki chiqish sanasidan keyin bo'lsa, to'liq qaytariladi.
 * - Paket va qo'lda yechilgan hisob bu yerda hisoblanmaydi (packageLeaveRefund ga qarang).
 */
export function refundTarget(
  charge: RefundableCharge,
  weekdays: Iterable<number>,
  freezes: DateRange[],
  holidays?: ReadonlySet<string> | null
): RefundTarget {
  const target = ZERO_TARGET();
  const end = charge.endDate;

  if (charge.kind === 'LESSON') {
    const day = charge.period ?? charge.periodStart;
    if (!day) return target;
    if (end && day > end) {
      target.LEAVE = { amount: charge.amount, lessons: 1 };
    } else if (isFrozen(day, freezes)) {
      target.FREEZE = { amount: charge.amount, lessons: 1 };
    }
    return target;
  }

  // Oylik va davr (PERIOD) hisoblari bir xil: davr oralig'idagi dars kunlariga mutanosib
  if ((charge.kind !== 'MONTHLY' && charge.kind !== 'PERIOD') || !charge.periodStart || !charge.periodEnd) return target;

  const covered = withoutHolidays(lessonDaysBetween(charge.periodStart, charge.periodEnd, weekdays), holidays);
  if (covered.length === 0) return target;
  const leaveDays = end ? covered.filter((d) => d > end) : [];
  const frozenDays = covered.filter((d) => !(end && d > end) && isFrozen(d, freezes));
  if (leaveDays.length === 0 && frozenDays.length === 0) return target;

  const unitPrice = charge.unitPrice ?? charge.amount;
  const unitCount = charge.unitCount && charge.unitCount > 0 ? charge.unitCount : covered.length;
  const part = (days: number) => round1000((unitPrice * days) / unitCount);

  let freezeAmt = Math.min(charge.amount, part(frozenDays.length));
  let leaveAmt = part(leaveDays.length);
  if (frozenDays.length + leaveDays.length >= covered.length) {
    // Hamma dars kunlari qaytarildi: yaxlitlash qoldig'i qolmasin
    if (leaveDays.length === 0) freezeAmt = charge.amount;
    leaveAmt = charge.amount - freezeAmt;
  }
  if (freezeAmt + leaveAmt > charge.amount) leaveAmt = Math.max(0, charge.amount - freezeAmt);

  target.FREEZE = { amount: freezeAmt, lessons: frozenDays.length };
  target.LEAVE = { amount: leaveAmt, lessons: leaveDays.length };
  return target;
}

/**
 * Paket: o'quvchi darslarni ishlatib bo'lganda yangi paket hisoblanadi.
 * Kerakli paketlar soni = floor(ishlatilgan darslar / paketdagi darslar) + 1.
 * (Masalan, 8 talik paket: 0-7 dars ishlatilgan → 1 paket, 8 ta → 2-paket hisoblanadi.)
 */
export function packagesNeeded(consumedLessons: number, perPackage: number): number {
  if (!perPackage || perPackage <= 0) return 1;
  return Math.floor(Math.max(0, consumedLessons) / perPackage) + 1;
}

/**
 * Paket: guruhdan chiqqanda ishlatilmagan darslar qaytariladi (oxirgi paketdan):
 *   paket narxi × ishlatilmagan darslar ÷ paketdagi darslar, 1000 ga yaxlitlanadi.
 */
export function packageLeaveRefund(
  packagePrice: number,
  perPackage: number,
  packagesCharged: number,
  consumedLessons: number
): { amount: number; lessons: number } {
  if (!perPackage || perPackage <= 0 || packagesCharged <= 0) return { amount: 0, lessons: 0 };
  const unused = Math.max(0, perPackage * packagesCharged - consumedLessons);
  const lessons = Math.min(unused, perPackage);
  if (lessons === 0) return { amount: 0, lessons: 0 };
  if (lessons === perPackage) return { amount: packagePrice, lessons };
  return { amount: Math.min(packagePrice, round1000((packagePrice * lessons) / perPackage)), lessons };
}

/** Davomat bo'yicha darsbay hisob qilinadimi? (billAbsent = markaz sozlamasi) */
export function shouldBillAttendance(status: string, billAbsent: boolean): boolean {
  if (status === 'PRESENT' || status === 'LATE') return true;
  return status === 'ABSENT' && billAbsent;
}

// ---------------------------------------------------------------------------
// Balans
// ---------------------------------------------------------------------------

export interface PaymentLike {
  amount: number;
  discount: number;
  refundedAmount: number;
}

/** To'lovning balansga qo'shadigan summasi (chegirma ham qarzni yopadi, qaytarilgan ayriladi) */
export function paymentCredit(p: PaymentLike): number {
  return p.amount + p.discount - p.refundedAmount;
}

export interface ChargeLike {
  amount: number;
  status: string;
  refunded: number;
}

/** Hisobning balansdan yechadigan sof summasi (bekor qilingan = 0) */
export function chargeNet(c: ChargeLike): number {
  return c.status === 'ACTIVE' ? c.amount - c.refunded : 0;
}

export function computeBalance(payments: PaymentLike[], charges: ChargeLike[]): number {
  const paid = payments.reduce((s, p) => s + paymentCredit(p), 0);
  const charged = charges.reduce((s, c) => s + chargeNet(c), 0);
  return paid - charged;
}

/**
 * Balansga hisoblanadigan to'lovmi? Avtomatik hisoblash boshlanishidan oldingi eski oylar uchun
 * to'lovlar hisobga olinmaydi (ular uchun hisob yozilmagan), aks holda hamma "ortiqcha to'lagan" bo'lib qoladi.
 */
export function paymentCounts(
  p: { paidAt: Date; forMonth: string },
  billingStart: Date
): boolean {
  return p.paidAt >= billingStart || p.forMonth >= monthOf(tashkentYmd(billingStart));
}

export function isDebtor(balance: number): boolean {
  return balance < 0;
}

// ---------------------------------------------------------------------------
// Kurs / guruh narx sozlamalarini tekshirish (API uchun)
// ---------------------------------------------------------------------------

const MAX_PRICE = 2_000_000_000;

function optionalMoney(v: unknown): number | null | 'bad' {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return 'bad';
  const r = Math.round(n);
  return r < 0 || r > MAX_PRICE ? 'bad' : r;
}

function optionalCount(v: unknown): number | null | 'bad' {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 500) return 'bad';
  return n;
}

export type PricingParse<T> = { ok: true; data: T } | { ok: false; error: string };

/** Kurs narx turi va narxlari: tanlangan turga mos narx majburiy */
export function parseCoursePricing(
  body: Record<string, unknown>,
  monthlyFee: number
): PricingParse<{
  pricingType: PricingType;
  lessonPrice: number | null;
  packagePrice: number | null;
  packageLessons: number | null;
}> {
  const pricingType = PRICING_TYPES.includes(body.pricingType as PricingType)
    ? (body.pricingType as PricingType)
    : 'MONTHLY';
  const lessonPrice = optionalMoney(body.lessonPrice);
  const packagePrice = optionalMoney(body.packagePrice);
  const packageLessons = optionalCount(body.packageLessons);
  if (lessonPrice === 'bad' || packagePrice === 'bad') {
    return { ok: false, error: "Narxni to'g'ri kiriting" };
  }
  if (packageLessons === 'bad') {
    return { ok: false, error: "Paketdagi darslar soni 1 dan 500 gacha bo'lsin" };
  }
  if (pricingType === 'PER_LESSON' && !lessonPrice) {
    return { ok: false, error: 'Bitta dars narxini kiriting' };
  }
  if (pricingType === 'PACKAGE' && (!packagePrice || !packageLessons)) {
    return { ok: false, error: 'Paket narxi va darslar sonini kiriting' };
  }
  if (pricingType === 'MONTHLY' && monthlyFee <= 0) {
    return { ok: false, error: 'Oylik narxni kiriting' };
  }
  return { ok: true, data: { pricingType, lessonPrice, packagePrice, packageLessons } };
}

/** Guruhda kurs narxini qayta belgilash. pricingType bo'sh = kurs turi; price bo'sh = kurs narxi */
export function parseGroupPricing(
  body: Record<string, unknown>
): PricingParse<{ pricingType: PricingType | null; price: number | null; packageLessons: number | null }> {
  const raw = body.pricingType;
  const pricingType =
    raw === undefined || raw === null || raw === ''
      ? null
      : PRICING_TYPES.includes(raw as PricingType)
        ? (raw as PricingType)
        : 'bad';
  if (pricingType === 'bad') return { ok: false, error: "Narx turi noto'g'ri" };
  const price = optionalMoney(body.price);
  if (price === 'bad') return { ok: false, error: "Guruh narxini to'g'ri kiriting" };
  const packageLessons = optionalCount(body.packageLessons);
  if (packageLessons === 'bad') {
    return { ok: false, error: "Paketdagi darslar soni 1 dan 500 gacha bo'lsin" };
  }
  return { ok: true, data: { pricingType, price, packageLessons } };
}
