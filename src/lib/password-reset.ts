import { createHash, randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { sameSecret } from '@/lib/secret-box';

/** Tiklash tokeni amal qilish muddati — 30 daqiqa */
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

/** Tokenning SHA-256 hashini hisoblash (bazada faqat shu saqlanadi) */
export function hashResetToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/** Tasodifiy 32 baytli bir martalik tiklash tokeni va uning SHA-256 hashi */
export function generateResetToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString('hex'); // 32 bayt = 64 hex belgi
  const tokenHash = hashResetToken(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Yangi parol qoidalarini tekshirish:
 * - kamida 8 ta belgi (maksimum 128 ta)
 * - bo'sh joy (probel/tab/yangi qator) bo'lmasligi kerak
 * - kamida bitta kichik (a-z) va bitta katta (A-Z) harf bo'lishi kerak
 */
export function validateStrongPassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return "Yangi parol kamida 8 ta belgidan iborat bo'lishi kerak";
  }
  if (password.length > 128) {
    return 'Parol juda uzun (maksimum 128 ta belgi)';
  }
  if (/\s/.test(password)) {
    return "Parolda bo'sh joy (probel) bo'lmasligi kerak";
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return 'Parolda kamida bitta katta va bitta kichik harf qatnashishi kerak';
  }
  return null;
}

/**
 * Tiklash tokenini xavfsiz tekshirish:
 * - format (64 hex belgi = 32 bayt)
 * - SHA-256 hash orqali qidirish va vaqtga bog'liq bo'lmagan (`sameSecret`) solishtirish
 * - bir martalilik (`usedAt === null`) va muddat (`expiresAt > now`)
 * - foydalanuvchi faolligi (`user.isActive`)
 */
export async function verifyResetTokenRecord(rawToken: unknown) {
  const cleaned = typeof rawToken === 'string' ? rawToken.trim().toLowerCase() : '';
  // Vaqt tahlilidan himoya uchun har doim SHA-256 hisoblaymiz
  const candidateHash = hashResetToken(cleaned || 'invalid-token');

  if (!/^[a-f0-9]{64}$/.test(cleaned)) {
    return null;
  }

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: candidateHash },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          isActive: true,
          sessionVersion: true,
        },
      },
    },
  });

  if (!record) return null;
  if (!sameSecret(record.tokenHash, candidateHash)) return null;
  if (record.usedAt !== null) return null;
  if (record.expiresAt.getTime() <= Date.now()) return null;
  if (!record.user.isActive) return null;

  return record;
}
