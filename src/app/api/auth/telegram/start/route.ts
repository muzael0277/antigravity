import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { botForCenter, centerBot, ensurePlatformWebhook, platformBot, type Bot } from '@/lib/telegram';
import { appOrigin } from '@/lib/social-auth';

const TG_REQUEST_COOKIE = 'tg_req';

/**
 * Telegram bot orqali kirish (purpose=login — faqat mavjud akkauntlar), yangi markaz egasi
 * sifatida ro'yxatdan o'tish (purpose=register — faqat ro'yxatdan o'tish sahifasidan)
 * yoki joriy akkauntga Telegramni ulash (purpose=link)
 * so'rovini yaratadi va botga havola qaytaradi.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const purpose =
    body.purpose === 'link'
      ? 'link'
      : body.purpose === 'register'
        ? 'register'
        : body.purpose === 'superadmin'
          ? 'superadmin'
          : 'login';

  // Kirish — platforma boti orqali; ulash — markazning o'z boti (bo'lmasa platforma boti)
  let userId: string | null = null;
  let bot: Bot | null;
  if (purpose === 'link') {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Avval tizimga kiring' }, { status: 401 });
    }
    userId = user.id;
    bot = await botForCenter(user.centerId);
    if (!bot) {
      return NextResponse.json(
        {
          error:
            user.role === 'ADMIN'
              ? "Avval markazingiz Telegram botini qo'shing (shu sahifadagi «Telegram bot» bo'limi)."
              : "O'quv markazingiz hali Telegram bot qo'shmagan. Administratorga murojaat qiling.",
        },
        { status: 503 }
      );
    }
  } else if (purpose === 'superadmin') {
    // Superadmin paneli: faqat platforma boti, raqam har safar Telegram kontakti orqali tasdiqlanadi
    bot = platformBot();
    if (!bot) {
      return NextResponse.json({ error: 'Platforma Telegram boti sozlanmagan' }, { status: 503 });
    }
  } else {
    // Markaz kirish sahifasi (/login?markaz=<slug>): shu markazning o'z boti
    const slug = purpose === 'login' ? String(body.center || '').trim().toLowerCase() : '';
    const center = /^[a-z0-9-]{1,80}$/.test(slug)
      ? await prisma.center.findUnique({ where: { slug }, select: { id: true } })
      : null;
    bot = (center ? await centerBot(center.id) : null) || platformBot();
    if (!bot) {
      return NextResponse.json(
        {
          error:
            "Telegram orqali kirish hali yoqilmagan. Telefon raqam yoki email bilan kiring.",
        },
        { status: 503 }
      );
    }
  }
  if (!bot.centerId) await ensurePlatformWebhook(appOrigin(req));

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
      botCenterId: bot.centerId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  const res = NextResponse.json({
    url: `https://t.me/${bot.username}?start=${token}`,
    botUsername: bot.username,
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
