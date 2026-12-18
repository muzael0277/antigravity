/**
 * Pul kiritish va ko'rsatish yordamchilari (sof funksiyalar, bazaga murojaat yo'q).
 * Maydonda "260 000" ko'rinadi, lekin saqlanadigan qiymat faqat raqamlar: "260000".
 * Sof bo'lgani uchun `node --test` da ham ishlaydi (`@/` importlari yo'q).
 *
 * `formatMoney` yagona manba: SMS (`sms-core.ts`) va chek (`receipt-core.ts`) ham shundan foydalanadi.
 */

/** Postgres INT chegarasi bilan mos (src/lib/validate.ts `MAX_MONEY`): 10 xonagacha */
export const MAX_MONEY_DIGITS = 10;

/** Matndan faqat raqamlarni qoldiradi: "260 000", "260,000", "260000 so'm" → "260000" */
export function digitsOnly(raw: string): string {
  return String(raw ?? '').replace(/\D+/g, '');
}

/** Raqamlar qatorini ming ajratgich bilan ko'rsatadi: "260000" → "260 000". Bosh nollar olib tashlanadi. */
export function formatMoneyDigits(digits: string): string {
  const d = digitsOnly(digits).replace(/^0+(?=\d)/, '');
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Butun so'mni ko'rsatish: 260000 → "260 000". Oddiy bo'shliq ishlatiladi (SMS'da 1 belgi,
 * printer shriftida ingichka bo'shliq chiqmaydi) va muhitga bog'liq emas (toLocaleString emas).
 */
export function formatMoney(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n);
  return (r < 0 ? '-' : '') + formatMoneyDigits(String(Math.abs(r)));
}

/**
 * Ekrandagi matndan butun so'm. Bo'sh yoki haddan katta bo'lsa null.
 * "260 000" → 260000, "260,000" → 260000, "" → null.
 */
export function parseMoneyInput(raw: string): number | null {
  const d = digitsOnly(raw);
  if (!d || d.length > MAX_MONEY_DIGITS) return null;
  const n = Number(d);
  return Number.isSafeInteger(n) ? n : null;
}

/** Yozish paytida kursor joyini saqlash uchun: matnning `caret` gacha qismidagi raqamlar soni */
export function digitsBeforeCaret(raw: string, caret: number): number {
  return digitsOnly(String(raw ?? '').slice(0, Math.max(0, caret))).length;
}

/** Formatlangan matnda `count` ta raqamdan keyingi kursor o'rni */
export function caretAfterDigits(formatted: string, count: number): number {
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] >= '0' && formatted[i] <= '9') {
      seen++;
      if (seen === count) return i + 1;
    }
  }
  return formatted.length;
}
