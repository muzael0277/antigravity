import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Bazada saqlanadigan maxfiy qiymatlarni (masalan, Telegram bot tokeni) shifrlash.
 * Kalit ENCRYPTION_KEY (yoki u bo'lmasa DATABASE_URL) dan hosil qilinadi.
 */
function key(source = process.env.ENCRYPTION_KEY || process.env.DATABASE_URL || 'local-dev-only') {
  return createHash('sha256').update(`lxcrm-box::${source}`).digest();
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/**
 * Ochib bo'lmasa (kalit o'zgargan va h.k.) null qaytaradi. ENCRYPTION_KEY keyin qo'shilgan bo'lsa,
 * avval DATABASE_URL kaliti bilan shifrlangan qiymatlar ham ochiladi.
 */
export function openSecret(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const [v, iv, tag, data] = sealed.split('.');
  if (v !== 'v1') return null;
  const sources = [process.env.ENCRYPTION_KEY, process.env.DATABASE_URL || 'local-dev-only'].filter((x): x is string => !!x);
  for (const source of sources) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', key(source), Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      // keyingi kalit
    }
  }
  return null;
}

/** Ikki maxfiy satrni vaqtga bog'liq bo'lmagan usulda solishtirish */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
