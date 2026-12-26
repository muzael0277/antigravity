/**
 * O'zbekiston telefon raqamlari: +998XXXXXXXXX (9 ta raqam operator kodi bilan).
 * Bo'sh joy, tire, qavs va nuqtalar olib tashlanadi. "998901234567" va
 * "901234567" kiritilsa, "+" va kod qo'shiladi.
 */
export const UZ_PHONE_HINT = '+998901234567';

export type PhoneResult = { ok: true; value: string } | { ok: false; error: string };

export function normalizeUzPhone(input: unknown): PhoneResult {
  const raw = String(input ?? '').trim();
  if (!raw) return { ok: false, error: 'Telefon raqamini kiriting' };

  let digits = raw.replace(/[\s()\-.]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);

  if (!/^\d+$/.test(digits)) {
    return {
      ok: false,
      error: `Telefon raqamida faqat raqamlar bo'lishi kerak (masalan ${UZ_PHONE_HINT})`,
    };
  }

  // 9 raqam: mahalliy format (901234567)
  if (digits.length === 9) digits = '998' + digits;

  if (digits.length !== 12 || !digits.startsWith('998')) {
    return {
      ok: false,
      error: `Telefon raqami noto'g'ri. +998 bilan boshlanadigan 12 ta raqam bo'lishi kerak (masalan ${UZ_PHONE_HINT})`,
    };
  }

  return { ok: true, value: '+' + digits };
}

/** Bo'sh qiymat null bo'ladi; noto'g'ri qiymat xato qaytaradi. */
export function normalizeOptionalUzPhone(input: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (!String(input ?? '').trim()) return { ok: true, value: null };
  const r = normalizeUzPhone(input);
  return r.ok ? { ok: true, value: r.value } : r;
}

/**
 * Telegram kontakti to'liq xalqaro raqam beradi ("+" bilan yoki siz). Unga kod qo'shilmaydi:
 * aks holda chet el raqami o'zbek raqamiga aylanib, begona akkauntga mos tushishi mumkin.
 */
export function telegramContactPhone(raw: string): string {
  return `+${raw.replace(/\D/g, '')}`;
}

/** Bazada uchrashi mumkin bo'lgan ko'rinishlar. Qisqa (998 siz) shakl faqat O'zbekiston raqami uchun. */
export function phoneVariants(raw: string): string[] {
  const digits = raw.replace(/\D/g, '');
  const variants = [`+${digits}`, digits];
  if (digits.length === 12 && digits.startsWith('998')) variants.push(digits.slice(3));
  return variants;
}
