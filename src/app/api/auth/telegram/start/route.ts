import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { telegramConfig } from '@/lib/telegram';

const TG_REQUEST_COOKIE = 'tg_req';

/**
 * Telegram bot orqali kirish (purpose=login) yoki joriy akkauntga Telegramni ulash (purpose=link)
 * so'rovini yaratadi va botga havola qaytaradi.
 */
export async function POST(req: NextRequest) {
  const { enabled, username } = telegramConfig();
  if (!enabled) {
    return NextResponse.json(
      { error: "Telegram bot hali sozlanmagan. Administrator TELEGRAM_BOT_TOKEN va TELEGRAM_BOT_USERNAME ni kiritishi kerak." },
      { status: 503 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const purpose = body.purpose === 'link' ? 'link' : 'login';

  let userId: string | null = null;
  if (purpose === 'link') {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Avval tizimga kiring' }, { status: 401 });
    }
    userId = user.id;
  }

  // Eskirgan so'rovlarni tozalash
  await prisma.telegramLoginRequest.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
  });

  const token = randomBytes(24).toString('base64url');
  await prisma.telegramLoginRequest.create({
    data: {
      token,
      purpose,
      userId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  const res = NextResponse.json({
    url: `https://t.me/${username}?start=${token}`,
    botUsername: username,
  });
  res.cookies.set(TG_REQUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/telegram',
    maxAge: 600,
  });
  return res;
}
