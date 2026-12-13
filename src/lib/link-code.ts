import { createHash, randomInt } from 'node:crypto';

/**
 * Hisobni Instagram/Facebook'ga ulash uchun bir martalik kod.
 * Harflar aralashmasligi uchun I, O, 0, 1 ishlatilmaydi. Kod 8 belgi.
 */
export const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LINK_CODE_LENGTH = 8;
export const LINK_CODE_TTL_MS = 10 * 60 * 1000;

export function newLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i++) {
    code += LINK_CODE_ALPHABET[randomInt(LINK_CODE_ALPHABET.length)];
  }
  return code;
}

/** Bazada kod o'rniga faqat hash saqlanadi */
export function hashLinkCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function isLinkCodeShape(code: string): boolean {
  return new RegExp(`^[${LINK_CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`).test(code);
}
