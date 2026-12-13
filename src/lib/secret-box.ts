import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Bazada saqlanadigan maxfiy qiymatlarni (masalan, Telegram bot tokeni) shifrlash.
 * Kalit ENCRYPTION_KEY (yoki u bo'lmasa DATABASE_URL) dan hosil qilinadi.
 */
function key() {
  const source = process.env.ENCRYPTION_KEY || process.env.DATABASE_URL || 'local-dev-only';
  return createHash('sha256').update(`lxcrm-box::${source}`).digest();
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** Ochib bo'lmasa (kalit o'zgargan va h.k.) null qaytaradi */
export function openSecret(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  try {
    const [v, iv, tag, data] = sealed.split('.');
    if (v !== 'v1') return null;
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Ikki maxfiy satrni vaqtga bog'liq bo'lmagan usulda solishtirish */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
