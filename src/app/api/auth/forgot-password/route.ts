import { createHash } from 'crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { appOrigin } from '@/lib/social-auth';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { generateResetToken, PASSWORD_RESET_TTL_MS } from '@/lib/password-reset';
import { sendPasswordResetEmail } from '@/lib/mailer';
import { notifyPasswordReset } from '@/lib/notify';

const GENERIC_MESSAGE =
  "Agar kiritilgan email tizimda mavjud bo'lsa, parolni tiklash havolasi emailga (va ulangan Telegram botga) yuborildi. Havola 30 daqiqa amal qiladi.";

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    const ipLimit = await checkRateLimit(`forgot:ip:${ip}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return rateLimitResponse(ipLimit.retryAfterSec);
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();

    if (!email || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Email manzilini to'g'ri kiriting" },
        { status: 400 }
      );
    }

    // Eskirgan tokenlarni orqa fonda tozalash (24 soatdan eski)
    prisma.passwordResetToken
      .deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      })
      .catch(() => undefined);

    // Email enumeration bo'lmasligi uchun per-email cheklov ham bir xil 200 javob qaytaradi
    const emailKey = createHash('sha256').update(email).digest('hex').slice(0, 32);
    const emailLimit = await checkRateLimit(`forgot:email:${emailKey}`, 3, 15 * 60 * 1000);
    if (!emailLimit.allowed) {
      return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });
    }

    const { rawToken, tokenHash } = generateResetToken();
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        fullName: true,
        email: true,
        telegramId: true,
        centerId: true,
        isActive: true,
      },
    });

    if (user && user.isActive && user.email) {
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
          requestIp: ip,
        },
      });

      const resetUrl = `${appOrigin(req)}/reset-password?token=${rawToken}`;
      const targetEmail = user.email;

      after(async () => {
        await Promise.allSettled([
          sendPasswordResetEmail({
            to: targetEmail,
            fullName: user.fullName,
            resetUrl,
          }),
          user.telegramId
            ? notifyPasswordReset({
                telegramId: user.telegramId,
                centerId: user.centerId,
                fullName: user.fullName,
                resetUrl,
              })
            : Promise.resolve(),
        ]);
      });
    }

    return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });
  } catch (error) {
    console.error('Forgot password error:', error);
    return NextResponse.json(
      { error: "Serverda xatolik yuz berdi. Qaytadan urinib ko'ring." },
      { status: 500 }
    );
  }
}
