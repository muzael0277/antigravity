/**
 * Kirish kartasi uchun bir martalik parol. Parol bazada faqat xesh sifatida saqlanadi, shuning uchun
 * eski parolni karta ustiga chiqarib bo'lmaydi: karta yangi parol yaratganda uni FAQAT bir marta
 * ko'rsatadi (javobda), saqlanmaydi va jurnalga yozilmaydi.
 * Testlar: login-card.test.ts.
 */
import { randomInt } from 'node:crypto';

// Chop etilgan kartada adashtiriladigan belgilar yo'q: 0/O, 1/l/I
const LOWER = 'abcdefghjkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

export const MIN_PASSWORD_LEN = 8; // password-policy.ts bilan bir xil (login-card.test.ts tekshiradi)
export const CARD_PASSWORD_LEN = 8;

export function generatePassword(
  length: number = CARD_PASSWORD_LEN,
  rand: (maxExclusive: number) => number = randomInt
): string {
  const len = Math.min(32, Math.max(MIN_PASSWORD_LEN, Math.floor(length) || CARD_PASSWORD_LEN));
  const all = LOWER + UPPER + DIGITS;
  const pick = (set: string) => set[rand(set.length)];
  // Har turdan kamida bittadan, qolgani tasodifiy; keyin aralashtiriladi
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  while (chars.length < len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export const PASSWORD_ALPHABET = LOWER + UPPER + DIGITS;
