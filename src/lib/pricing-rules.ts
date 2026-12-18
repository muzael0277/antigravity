/**
 * Narx qoidalari (sof funksiyalar, bazaga murojaat yo'q): narx manbasi belgilari, shubhali
 * narxni aniqlash ("260" ≠ "260 000") va narx o'zgarishi tarixi uchun farq.
 *
 * Tizim narxni o'zi hech qachon o'zgartirmaydi: faqat ogohlantiradi. Server esa xavfli holatlarda
 * (0 so'm, 1000 dan kam, 10 barobar farq) foydalanuvchi aniq tasdiqlashini talab qiladi.
 * `@/` importlari yo'q: serverda, brauzerda va `node --test` da ishlaydi.
 */
import { formatMoney, parseMoneyInput } from './money-input.ts';
import {
  PRICING_LABELS,
  coursePriceFor,
  resolvePricing,
  type CoursePricing,
  type GroupPricing,
  type PricingType,
} from './billing.ts';

// ---------------------------------------------------------------------------
// Narx manbasi
// ---------------------------------------------------------------------------

export type PriceSource = 'COURSE' | 'GROUP' | 'PERSONAL';

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  COURSE: 'Kurs narxi',
  GROUP: 'Guruh narxi',
  PERSONAL: 'Shaxsiy narx',
};

export const PRICE_SOURCE_HINTS: Record<PriceSource, string> = {
  COURSE: 'Narx kursdan olinadi',
  GROUP: 'Guruhda kursdan farqli narx belgilangan',
  PERSONAL: "O'quvchiga shaxsiy narx yoki chegirma qo'yilgan",
};

export function priceSourceLabel(source: string | null | undefined): string {
  return source && source in PRICE_SOURCE_LABELS ? PRICE_SOURCE_LABELS[source as PriceSource] : '—';
}

export interface EffectivePricingView {
  type: PricingType;
  /** Guruh uchun amaldagi narx (shaxsiy chegirmasiz) */
  price: number;
  lessons: number | null;
  /** Narx qayerdan olingani: kurs yoki guruh */
  source: 'COURSE' | 'GROUP';
  /** Shu narx turi uchun kursdagi narx (meros qiymat) */
  coursePrice: number;
}

/** Guruhning amaldagi narxi: serverdagi `resolvePricing` bilan bir xil qoida (nusxa emas) */
export function effectivePricingView(course: CoursePricing, group: GroupPricing): EffectivePricingView {
  const r = resolvePricing({ course, group, personal: null });
  return {
    type: r.pricingType,
    price: r.unitPrice,
    lessons: r.packageLessons,
    source: r.source === 'GROUP' ? 'GROUP' : 'COURSE',
    coursePrice: coursePriceFor(r.pricingType, course),
  };
}

// ---------------------------------------------------------------------------
// Shubhali narx
// ---------------------------------------------------------------------------

/** Haqiqiy narx bundan kam bo'lmaydi (eng kichik pul birligi 1000 so'm; hisoblar 1000 ga yaxlitlanadi) */
export const MIN_REALISTIC_PRICE = 1000;

export type PriceWarningKind = 'ZERO' | 'LIKELY_THOUSANDS' | 'BIG_DIFFERENCE';

export interface PriceWarning {
  kind: PriceWarningKind;
  /** true bo'lsa, saqlash uchun foydalanuvchi aniq tasdiqlashi shart (server 409 qaytaradi) */
  needsConfirm: boolean;
  message: string;
  /** Taxminiy to'g'ri qiymat: 260 → 260 000 */
  suggested?: number;
}

/**
 * Kiritilgan narxni tekshiradi.
 * - 0 so'm: bepul bo'ladi, hisob yozilmaydi → tasdiq kerak.
 * - 0 < narx < 1000: "ming" xatosi ehtimoli (260 ← 260 000) → tasdiq kerak.
 * - `base` (kurs yoki oldingi narx) bilan farq ≥ 2 barobar yoki ≤ 0,5: ogohlantirish;
 *   10 barobar yoki undan ko'p farq: tasdiq kerak.
 * - `base` o'zi 1000 dan kam bo'lsa (xato kiritilgan narx), u bilan solishtirilmaydi: "260" ni
 *   "260 000" ga to'g'rilash "1000 barobar oshdi" deb tasdiq so'ramasligi kerak.
 */
export function checkPrice(params: {
  value: number | null | undefined;
  base?: number | null;
  baseLabel?: string;
}): PriceWarning | null {
  const { value, base } = params;
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const baseLabel = params.baseLabel ?? 'kurs narxi';

  if (value === 0) {
    return {
      kind: 'ZERO',
      needsConfirm: true,
      message: "Narx 0 so'm: bu guruh bepul bo'ladi va o'quvchilarga hisob yozilmaydi.",
    };
  }
  if (value > 0 && value < MIN_REALISTIC_PRICE) {
    return {
      kind: 'LIKELY_THOUSANDS',
      needsConfirm: true,
      message: `${formatMoney(value)} so'm juda kam. ${formatMoney(value * 1000)} so'm demoqchimisiz?`,
      suggested: value * 1000,
    };
  }
  if (base && base >= MIN_REALISTIC_PRICE && value >= MIN_REALISTIC_PRICE) {
    const ratio = value / base;
    if (ratio <= 0.5 || ratio >= 2) {
      const pct = Math.round((Math.abs(value - base) / base) * 100);
      const dir = value < base ? 'past' : 'yuqori';
      return {
        kind: 'BIG_DIFFERENCE',
        needsConfirm: ratio >= 10 || ratio <= 0.1,
        message: `Narx ${baseLabel}dan ${pct}% ${dir}: ${baseLabel} ${formatMoney(base)} so'm, kiritilgan ${formatMoney(value)} so'm.`,
      };
    }
  }
  return null;
}

/** Guruhda qayta belgilangan narxning kurs narxiga nisbatan holati (meros bo'lsa null) */
export function groupPriceIssue(course: CoursePricing, group: GroupPricing): PriceWarning | null {
  if (group.price === null || group.price === undefined) return null;
  const view = effectivePricingView(course, group);
  return checkPrice({ value: group.price, base: view.coursePrice });
}

/**
 * Guruh narxi maydoni ostidagi izoh va ogohlantirish. Formada ham, serverdagi tekshiruvda ham
 * shu qoida ishlaydi: bo'sh qoldirilsa kurs narxi qo'llanadi, to'ldirilsa kursni bosib o'tadi.
 */
export function groupPriceHints(
  course: CoursePricing | null | undefined,
  input: { pricingType?: string | null; price?: string | null },
): { help: string | null; warn: PriceWarning | null } {
  if (!course) return { help: null, warn: null };
  const type = input.pricingType && input.pricingType in PRICING_LABELS ? (input.pricingType as PricingType) : null;
  const view = effectivePricingView(course, { pricingType: type, price: null, packageLessons: null });
  const typeLabel = PRICING_LABELS[view.type];
  const digits = (input.price ?? '').replace(/\s+/g, '');
  if (digits === '') {
    return {
      help:
        view.coursePrice > 0
          ? `Bo'sh qoldirilsa kurs narxi qo'llanadi: ${formatMoney(view.coursePrice)} so'm (${typeLabel})`
          : `Kursda "${typeLabel}" narxi belgilanmagan: guruh narxini kiriting`,
      warn: null,
    };
  }
  const value = Number(digits);
  return {
    help:
      view.coursePrice > 0
        ? `${PRICE_SOURCE_LABELS.COURSE}: ${formatMoney(view.coursePrice)} so'm. Bu guruhda kiritilgan narx kursnikini bosib o'tadi`
        : null,
    warn: Number.isFinite(value) ? checkPrice({ value, base: view.coursePrice }) : null,
  };
}

/** Qaysi narx maydoni haqida ogohlantirish */
export interface FieldWarning extends PriceWarning {
  field: PriceField;
}

/**
 * Guruh saqlanayotganda narxni tekshirish. `prev` berilsa (tahrirlash) va narx ham, narx turi ham,
 * kurs ham o'zgarmagan bo'lsa, eski (allaqachon saqlangan) narx uchun qayta so'ralmaydi.
 */
export function groupPriceWarnings(input: {
  course: CoursePricing;
  next: GroupPricing;
  prev?: GroupPricing | null;
  courseChanged?: boolean;
}): FieldWarning[] {
  const { course, next, prev, courseChanged } = input;
  if (next.price === null || next.price === undefined) return [];
  if (prev && !courseChanged && prev.price === next.price && prev.pricingType === next.pricingType) return [];
  const view = effectivePricingView(course, next);
  const w = checkPrice({ value: next.price, base: view.coursePrice, baseLabel: 'kurs narxi' });
  return w ? [{ ...w, field: 'price' }] : [];
}

const COURSE_PRICE_FIELD: Record<PricingType, 'monthlyFee' | 'lessonPrice' | 'packagePrice'> = {
  MONTHLY: 'monthlyFee',
  PER_LESSON: 'lessonPrice',
  PACKAGE: 'packagePrice',
};

/**
 * Kurs saqlanayotganda narxni tekshirish: faqat tanlangan narx turiga tegishli maydon
 * (boshqa turdagi 0 yoki bo'sh qiymatlar ogohlantirilmaydi). Tahrirlashda oldingi narx bilan
 * solishtiriladi (faqat tur o'zgarmagan bo'lsa) va narx o'zgarmagan bo'lsa so'ralmaydi.
 */
export function coursePriceWarnings(input: { next: CoursePricing; prev?: CoursePricing | null }): FieldWarning[] {
  const { next, prev } = input;
  const field = COURSE_PRICE_FIELD[next.pricingType];
  const value = coursePriceFor(next.pricingType, next);
  const prevValue = prev && prev.pricingType === next.pricingType ? coursePriceFor(prev.pricingType, prev) : null;
  if (prev && prevValue === value) return [];
  const w = checkPrice({ value, base: prevValue, baseLabel: 'oldingi narx' });
  return w ? [{ ...w, field }] : [];
}

/**
 * Kursning amaldagi narx sozlamasi (tarix uchun): narx turi va faqat shu turga tegishli narx
 * maydoni (paket bo'lsa darslar soni ham). Boshqa turdagi maydonlar tarixni ifloslantirmaydi.
 */
export function coursePricingSnapshot(c: CoursePricing): PricingSnapshot {
  const snap: PricingSnapshot = { pricingType: c.pricingType };
  snap[COURSE_PRICE_FIELD[c.pricingType]] = coursePriceFor(c.pricingType, c);
  if (c.pricingType === 'PACKAGE') snap.packageLessons = c.packageLessons;
  return snap;
}

/** Ogohlantirish tegishli maydon: kurs/guruh narx maydonlari yoki o'quvchining shaxsiy narxi */
export interface LabeledWarning extends PriceWarning {
  field: PriceField | 'personalPrice';
}

/** Server javobi uchun matn: "Oylik narx: 260 so'm juda kam..." */
export function describeFieldWarnings(warnings: LabeledWarning[]): string {
  return warnings
    .map((w) => `${w.field === 'personalPrice' ? 'Shaxsiy narx' : PRICE_FIELD_LABELS[w.field]}: ${w.message}`)
    .join(' ');
}

// ---------------------------------------------------------------------------
// Shaxsiy narx / chegirma (o'quvchi bo'yicha)
// ---------------------------------------------------------------------------

export const PERSONAL_PRICE_MODES = ['PRICE', 'PERCENT', 'AMOUNT'] as const;
export type PersonalPriceMode = (typeof PERSONAL_PRICE_MODES)[number];

/** Shaxsiy narx yoki chegirmadan keyin hosil bo'ladigan narx (butun so'm, 0 dan past emas) */
export function personalResultPrice(mode: PersonalPriceMode, value: number, base: number): number {
  const raw = mode === 'PRICE' ? value : mode === 'PERCENT' ? base * (1 - value / 100) : base - value;
  return Math.max(0, Math.round(raw));
}

/**
 * O'quvchiga shaxsiy narx yoki chegirma qo'yishdan oldingi tekshiruv. `base` — guruhning shaxsiy
 * chegirmasiz amaldagi narxi. Formada ham, serverda ham shu funksiya ishlaydi.
 * - Qat'iy narx: guruh narxi bilan bir xil qoida (0, 1000 dan kam, 10 barobar farq).
 * - Chegirma: oddiy chegirma ogohlantirilmaydi; natija narx 0 bo'lsa yoki asl narxning o'ndan biriga
 *   tushsa (chegirma 90% dan ko'p) tasdiq kerak.
 */
export function personalPriceWarning(input: {
  mode: string;
  value: number | null | undefined;
  base: number | null | undefined;
}): PriceWarning | null {
  const { mode, value, base } = input;
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (mode === 'PRICE') {
    const w = checkPrice({ value, base, baseLabel: 'guruh narxi' });
    return w?.kind === 'ZERO'
      ? { ...w, message: "Narx 0 so'm: o'quvchiga hisob yozilmaydi (bepul)." }
      : w;
  }
  if ((mode !== 'PERCENT' && mode !== 'AMOUNT') || !base || base <= 0) return null;
  const result = personalResultPrice(mode, value, base);
  if (result === 0) {
    return {
      kind: 'ZERO',
      needsConfirm: true,
      message: "Chegirmadan keyin narx 0 so'm bo'ladi: o'quvchiga hisob yozilmaydi (bepul).",
    };
  }
  if (result <= base * 0.1) {
    return {
      kind: 'BIG_DIFFERENCE',
      needsConfirm: true,
      message: `Chegirmadan keyin narx ${formatMoney(result)} so'm bo'ladi (guruh narxi ${formatMoney(base)} so'm): chegirma 90% dan ko'p.`,
    };
  }
  return null;
}

/**
 * Shaxsiy narx formasidagi "Qiymat" maydonining sonli qiymati. So'mda (narx, summa chegirmasi)
 * maydon faqat raqam ko'rsatadi, shuning uchun "12.5" ham "125" deb o'qiladi (ekrandagi bilan bir xil);
 * foizda oddiy son. Bo'sh yoki noto'g'ri bo'lsa null.
 */
export function personalFieldValue(mode: string, raw: string | null | undefined): number | null {
  const text = String(raw ?? '').trim();
  if (text === '') return null;
  if (mode === 'PERCENT') {
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return parseMoneyInput(text);
}

/**
 * Shaxsiy narx formasi: "Qiymat" maydoni ostidagi izoh (chegirmasiz narx, chegirmadan keyingi narx)
 * va ogohlantirish. Guruh narxi (`base`) noma'lum bo'lsa yoki qiymat hali yozilmagan bo'lsa
 * ogohlantirilmaydi. Server shu qoidani `personalPriceWarning` orqali alohida qayta tekshiradi.
 */
export function personalPriceHints(input: {
  mode: string;
  value: string | null | undefined;
  base: number | null | undefined;
}): { help: string | null; warn: string | null } {
  const { mode, base } = input;
  if (!base || base <= 0) return { help: null, warn: null };
  const plain = `Chegirmasiz narx: ${formatMoney(base)} so'm`;
  const value = personalFieldValue(mode, input.value);
  if (value === null) return { help: plain, warn: null };
  if (mode === 'PERCENT' && value > 100) return { help: plain, warn: "Chegirma foizi 100 dan oshmasin." };
  const warning = personalPriceWarning({ mode, value, base });
  const warn = warning ? warning.message : null;
  if (mode === 'PERCENT' || mode === 'AMOUNT') {
    const result = personalResultPrice(mode, value, base);
    return { help: `Chegirmadan keyin narx: ${formatMoney(result)} so'm (chegirmasiz ${formatMoney(base)} so'm)`, warn };
  }
  return { help: plain, warn };
}

// ---------------------------------------------------------------------------
// Narx o'zgarishi tarixi
// ---------------------------------------------------------------------------

export const PRICE_ENTITY_TYPES = ['COURSE', 'GROUP'] as const;
export type PriceEntityType = (typeof PRICE_ENTITY_TYPES)[number];

export const PRICE_FIELDS = [
  'pricingType',
  'monthlyFee',
  'lessonPrice',
  'packagePrice',
  'packageLessons',
  'price',
] as const;
export type PriceField = (typeof PRICE_FIELDS)[number];

export const PRICE_FIELD_LABELS: Record<PriceField, string> = {
  pricingType: "To'lov turi",
  monthlyFee: 'Oylik narx',
  lessonPrice: 'Dars narxi',
  packagePrice: 'Paket narxi',
  packageLessons: 'Paketdagi darslar',
  price: 'Guruh narxi',
};

export type PricingSnapshot = Partial<Record<PriceField, string | number | null | undefined>>;

export interface PriceDiff {
  field: PriceField;
  oldValue: string | null;
  newValue: string | null;
}

function norm(v: string | number | null | undefined): string | null {
  return v === null || v === undefined || v === '' ? null : String(v);
}

/** Faqat `after`da berilgan maydonlar solishtiriladi; o'zgargani qaytariladi */
export function diffPricing(before: PricingSnapshot, after: PricingSnapshot): PriceDiff[] {
  const out: PriceDiff[] = [];
  for (const field of PRICE_FIELDS) {
    if (!(field in after)) continue;
    const oldValue = norm(before[field]);
    const newValue = norm(after[field]);
    if (oldValue !== newValue) out.push({ field, oldValue, newValue });
  }
  return out;
}

/** Tarix qatorida qiymatni ko'rsatish: turi nomi yoki pul/son; bo'sh = "—" */
export function formatPriceValue(field: PriceField | string, value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'pricingType') return PRICING_LABELS[value as PricingType] ?? value;
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return field === 'packageLessons' ? `${n} ta` : `${formatMoney(n)} so'm`;
}
