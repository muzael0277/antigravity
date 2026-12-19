/**
 * To'lov usullari va to'lov maqsadlari — yagona manba (sof funksiyalar, bazaga murojaat yo'q).
 *
 * Avval usul nomlari beshta joyda (moliya sahifasi, o'quvchi profili, dashboard, chek, Telegram xabari)
 * alohida yozilgan edi: yangi usul qo'shilsa birortasi unutilib qolardi. Endi hammasi shu yerdan olinadi.
 * `@/` importlari yo'q: serverda, brauzerda va `node --test` da ishlaydi.
 */

// ---------------------------------------------------------------------------
// Usullar
// ---------------------------------------------------------------------------

/** Prisma `PaymentMethod` enum'i bilan bir xil tartib va qiymatlar */
export const PAYMENT_METHODS = ['CASH', 'CARD', 'UZUM', 'PAYME', 'CLICK', 'TRANSFER', 'OTHER'] as const;
export type PaymentMethodKey = (typeof PAYMENT_METHODS)[number];

export const DEFAULT_METHOD: PaymentMethodKey = 'CASH';

export const METHOD_LABELS: Record<PaymentMethodKey, string> = {
  CASH: 'Naqd',
  CARD: 'Karta',
  UZUM: 'Uzum',
  PAYME: 'Payme',
  CLICK: 'Click',
  TRANSFER: "O'tkazma",
  OTHER: 'Boshqa',
};

/** Telegram xabarida gap ichida: "Summa: 500 000 so'm (naqd)" */
const METHOD_NOTICE: Record<PaymentMethodKey, string> = {
  CASH: 'naqd',
  CARD: 'karta',
  UZUM: 'Uzum',
  PAYME: 'Payme',
  CLICK: 'Click',
  TRANSFER: "o'tkazma",
  OTHER: 'boshqa usul',
};

/** "Boshqa" usul uchun foydalanuvchi yozadigan nomning uzunligi */
export const CUSTOM_LABEL_MAX = 40;

export function isPaymentMethod(value: unknown): value is PaymentMethodKey {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}

/** "  Humo   karta " → "Humo karta"; bo'sh bo'lsa null */
export function cleanMethodLabel(raw: unknown): string | null {
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_LABEL_MAX)
    .trim();
  return s || null;
}

/** Ekranda ko'rsatiladigan usul nomi. O'zi yozgan nomi bo'lsa — shu (OTHER uchun). */
export function methodDisplay(method: string, custom?: string | null): string {
  const c = cleanMethodLabel(custom);
  if (c) return c;
  return isPaymentMethod(method) ? METHOD_LABELS[method] : String(method);
}

/** Telegram/SMS matni uchun kichik harfli ko'rinish */
export function methodNotice(method: string, custom?: string | null): string {
  const c = cleanMethodLabel(custom);
  if (c) return c;
  return isPaymentMethod(method) ? METHOD_NOTICE[method] : String(method);
}

/** Jadval va chek ro'yxati uchun: "Naqd + Karta" (takrorlangan usul bir marta) */
export function methodsDisplay(lines: { method: string; methodLabel?: string | null }[]): string {
  const seen: string[] = [];
  for (const l of lines) {
    const t = methodDisplay(l.method, l.methodLabel);
    if (!seen.includes(t)) seen.push(t);
  }
  return seen.join(' + ');
}

/**
 * Hisobotda usul bo'yicha guruhlash kaliti: o'zi yozgan nom bo'lsa — shu nom, aks holda enum qiymati
 * (CASH, CARD, ... eski kalitlar o'zgarmaydi; ekran nomi `methodDisplay` bilan bir xil qoidada).
 */
export function methodReportKey(method: string, custom?: string | null): string {
  return cleanMethodLabel(custom) ?? String(method);
}

/** Bo'lingan to'lov uchun: "naqd + karta" (takrorlangan usul bir marta) */
export function methodsNotice(lines: { method: string; methodLabel?: string | null }[]): string {
  const seen: string[] = [];
  for (const l of lines) {
    const t = methodNotice(l.method, l.methodLabel);
    if (!seen.includes(t)) seen.push(t);
  }
  return seen.join(' + ');
}

// ---------------------------------------------------------------------------
// Maqsadlar
// ---------------------------------------------------------------------------

/** Prisma `PaymentPurpose` enum'i bilan bir xil */
export const PAYMENT_PURPOSES = ['TUITION', 'REGISTRATION', 'BOOKS', 'EXAM', 'OTHER'] as const;
export type PaymentPurposeKey = (typeof PAYMENT_PURPOSES)[number];

export const DEFAULT_PURPOSE: PaymentPurposeKey = 'TUITION';

export const PURPOSE_LABELS: Record<PaymentPurposeKey, string> = {
  TUITION: "O'qish to'lovi",
  REGISTRATION: "Ro'yxatdan o'tish",
  BOOKS: 'Kitob va materiallar',
  EXAM: 'Imtihon',
  OTHER: 'Boshqa',
};

export function isPaymentPurpose(value: unknown): value is PaymentPurposeKey {
  return typeof value === 'string' && (PAYMENT_PURPOSES as readonly string[]).includes(value);
}

export function purposeDisplay(purpose: string | null | undefined): string {
  if (purpose == null) return PURPOSE_LABELS[DEFAULT_PURPOSE];
  return isPaymentPurpose(purpose) ? PURPOSE_LABELS[purpose] : String(purpose);
}

/**
 * Faqat o'qish to'lovi o'quvchining o'qish balansini oshiradi (qarzni yopadi).
 * Ro'yxatdan o'tish, kitob, imtihon va boshqa to'lovlar kirim hisoblanadi, lekin o'qish qarziga ta'sir qilmaydi.
 * Eski yozuvlar (maqsadi yo'q) o'qish to'lovi hisoblanadi — shuning uchun mavjud balanslar o'zgarmaydi.
 */
export function creditsTuition(purpose: string | null | undefined): boolean {
  return purpose == null || purpose === 'TUITION';
}
