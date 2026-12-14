import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, hashPassword } from '@/lib/auth';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import {
  validateStrongPassword,
  verifyResetTokenRecord,
} from '@/lib/password-reset';

const INVALID_TOKEN_ERROR =
  "Tiklash havolasi yaroqsiz, ishlatilgan yoki amal qilish muddati (30 daqiqa) tugagan. Qaytadan so'rov yuboring.";

/** Sahifa ochilganda token hali yaroqli ekanini tekshirish */
export async function GET(req: NextRequest) {
  const ip = clientIp(req);
  const rl = await checkRateLimit(`reset-check:ip:${ip}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const token = req.nextUrl.searchParams.get('token') || '';
  const record = await verifyResetTokenRecord(token);
  if (!record) {
    return NextResponse.json(
      { valid: false, error: INVALID_TOKEN_ERROR },
      { status: 400 }
    );
  }

  return NextResponse.json({ valid: true });
}

/** Yangi parolni o'rnatish, tokenni bir martalik yopish va eski sessiyalarni bekor qilish */
export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    const rl = await checkRateLimit(`reset-submit:ip:${ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec);
    }

    const body = await req.json().catch(() => ({}));
    const token = String(body.token || '');
    const password = typeof body.password === 'string' ? body.password : '';

    const pwError = validateStrongPassword(password);
    if (pwError) {
      return NextResponse.json({ error: pwError }, { status: 400 });
    }

    const record = await verifyResetTokenRecord(token);
    if (!record) {
      return NextResponse.json({ error: INVALID_TOKEN_ERROR }, { status: 400 });
    }

    const passwordHash = await hashPassword(password);
    const now = new Date();

    const applied = await prisma.$transaction(async (tx) => {
      // Tokenni atomik ravishda bir martalik ishlatilgan deb belgilash
      const consumed = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (consumed.count !== 1) {
        return false;
      }

      // Shu foydalanuvchining qolgan ishlatilmagan tiklash tokenlarini ham bekor qilish
      await tx.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null },
        data: { usedAt: now },
      });

      // Yangi parol va oshirilgan sessionVersion -> barcha eski sessiyalar bekor bo'ladi
      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          sessionVersion: (record.user.sessionVersion ?? 0) + 1,
        },
      });

      return true;
    });

    if (!applied) {
      return NextResponse.json({ error: INVALID_TOKEN_ERROR }, { status: 400 });
    }

    const res = NextResponse.json({
      ok: true,
      message: "Parolingiz muvaffaqiyatli yangilandi. Endi yangi parol bilan tizimga kiring.",
    });

    // Shu brauzerda eski sessiya cookie qolgan bo'lsa tozalab yuboramiz
    res.cookies.set(AUTH_COOKIE_NAME, '', {
      ...AUTH_COOKIE_OPTIONS,
      maxAge: 0,
    });

    return res;
  } catch (error) {
    console.error('Reset password error:', error);
    return NextResponse.json(
      { error: "Parolni yangilashda xatolik yuz berdi. Qaytadan urinib ko'ring." },
      { status: 500 }
    );
  }
}
