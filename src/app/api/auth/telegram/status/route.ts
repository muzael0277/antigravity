import { after, NextRequest, NextResponse } from 'next/server';
import { centerBlockedFor } from '@/lib/platform-auth';
import { BLOCKED_LOGIN_MESSAGE } from '@/lib/platform-core';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { appOrigin, findOrCreateSocialUser, landingPath, setSessionCookie } from '@/lib/social-auth';
import { centerLoginPath, ownCenterBotFor, platformBot, sendMessage } from '@/lib/telegram';
import { alreadyMemberText } from '@/lib/platform-bot-core';
import { phoneVariants } from '@/lib/telegram-bot';
import { isPlatformAdminContact } from '@/lib/plans';
import { SUPERADMIN_COOKIE_NAME, SUPERADMIN_COOKIE_OPTIONS, signSuperadminToken } from '@/lib/session';
import { logPlatform } from '@/lib/platform-service';

const COOKIE = 'tg_req';

const userSelect = {
  id: true,
  role: true,
  centerId: true,
  isActive: true,
  sessionVersion: true,
} as const;

/**
 * Telegram orqali tasdiqlangan raqam bilan: shu raqamli mavjud akkauntga Telegramni
 * ulaydi. Yangi akkaunt (markaz egasi — ADMIN) faqat ro'yxatdan o'tish sahifasidan
 * (purpose=register) ochiladi; kirishda (login) notanish raqamga xabar qaytadi.
 */
const NOT_REGISTERED =
  "Siz bu raqam orqali ro'yxatdan o'tmagansiz. Markazingiz administratori bilan bog'laning.";

async function registerByPhone(request: {
  purpose: string;
  telegramId: string | null;
  phone: string | null;
  fullName: string | null;
  username: string | null;
  botCenterId: string | null;
}) {
  const telegramId = request.telegramId!;
  const phone = request.phone!;
  const existing = await prisma.user.findFirst({
    where: { phone: { in: phoneVariants(phone) } },
    select: { ...userSelect, telegramId: true },
  });
  if (existing) {
    if (request.botCenterId && existing.centerId !== request.botCenterId) {
      return { error: 'Bu raqam boshqa o‘quv markazida ro‘yxatdan o‘tgan' } as const;
    }
    if (existing.telegramId && existing.telegramId !== telegramId) {
      return { error: 'Bu raqamli akkauntga boshqa Telegram ulangan. Administratorga murojaat qiling.' } as const;
    }
    const { telegramId: _t, ...rest } = await prisma.user.update({
      where: { id: existing.id },
      data: { telegramId },
      select: { ...userSelect, telegramId: true },
    });
    void _t;
    return rest;
  }
  if (request.purpose !== 'register') {
    return { error: NOT_REGISTERED } as const;
  }
  if (request.botCenterId) {
    return {
      error: "Bu raqam bilan o'quvchi yoki xodim topilmadi. O'quv markazingiz administratoriga murojaat qiling.",
    } as const;
  }
  const owner = await prisma.user.create({
    data: {
      fullName: (request.fullName || request.username || 'Foydalanuvchi').trim().slice(0, 120),
      phone,
      role: 'ADMIN',
      telegramId,
    },
    select: userSelect,
  });
  const bot = platformBot();
  if (bot) {
    after(() =>
      sendMessage(bot, telegramId, "✅ Ro'yxatdan muvaffaqiyatli o'tdingiz! Saytda markazingizni yarating. Keyingi safar «Telegram» tugmasi orqali kirasiz.")
    );
  }
  return owner;
}

/**
 * Kim qaysi bot orqali kira oladi:
 *  - markaz boti — faqat shu markaz foydalanuvchilari;
 *  - platforma boti — markaz egalari; markazida o'z boti bo'lgan xodim/o'quvchi o'sha botga yo'naltiriladi.
 */
async function botMismatch(
  botCenterId: string | null,
  user: { role: string; centerId: string | null },
  origin: string,
  purpose: string
): Promise<string | null> {
  if (botCenterId) {
    return user.centerId === botCenterId
      ? null
      : 'Bu Telegram akkaunt boshqa o‘quv markaziga ulangan. Administratorga murojaat qiling.';
  }
  if (purpose === 'register' && user.role !== 'ADMIN') {
    const center = user.centerId
      ? await prisma.center.findUnique({ where: { id: user.centerId }, select: { name: true } })
      : null;
    return alreadyMemberText(center?.name ?? null);
  }
  const own = await ownCenterBotFor(user);
  return own
    ? `Siz markazingiz boti (@${own.username}) orqali kirasiz. Kirish sahifasi: ${origin}${centerLoginPath(own.slug)}`
    : null;
}

function clearCookie(res: NextResponse) {
  res.cookies.set(COOKIE, '', { path: '/api/auth/telegram', maxAge: 0 });
  return res;
}

/**
 * Brauzer shu so'rovni bir necha soniyada bir tekshiradi. So'rov tokeni faqat
 * httpOnly cookie da — boshqa qurilma uni "o'g'irlab" kira olmaydi.
 */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(COOKIE)?.value;
  if (!token) return NextResponse.json({ status: 'expired' });

  const request = await prisma.telegramLoginRequest.findUnique({ where: { token } });
  if (!request || request.usedAt || request.expiresAt < new Date()) {
    return clearCookie(NextResponse.json({ status: 'expired' }));
  }
  if (!request.confirmedAt || !request.telegramId) {
    return NextResponse.json({ status: 'pending' });
  }

  // Bir martalik: parallel so'rovlar ikki marta ishlatolmasin
  const { count } = await prisma.telegramLoginRequest.updateMany({
    where: { id: request.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (count === 0) return clearCookie(NextResponse.json({ status: 'expired' }));

  if (request.purpose === 'superadmin') {
    // Faqat Telegram kontakti orqali tasdiqlangan va PLATFORM_ADMINS dagi raqam
    if (!request.phone || !isPlatformAdminContact({ phone: request.phone, email: null })) {
      return clearCookie(
        NextResponse.json({ status: 'error', error: 'Bu raqamga superadmin huquqi berilmagan' })
      );
    }
    const name = (request.fullName || request.username || 'Superadmin').slice(0, 80);
    const token = await signSuperadminToken({ phone: request.phone, name });
    await logPlatform(
      { id: `superadmin:${request.phone}`, fullName: name },
      { action: 'LOGIN', summary: 'Superadmin panelga kirdi (Telegram)' }
    );
    const res = NextResponse.json({ status: 'ok', redirect: '/superadmin' });
    clearCookie(res);
    res.cookies.set(SUPERADMIN_COOKIE_NAME, token, SUPERADMIN_COOKIE_OPTIONS);
    return res;
  }

  if (request.purpose === 'link') {
    const user = await getCurrentUser();
    if (!user || user.id !== request.userId) {
      return clearCookie(NextResponse.json({ status: 'error', error: 'Sessiya mos kelmadi' }));
    }
    const other = await prisma.user.findFirst({
      where: { telegramId: request.telegramId, id: { not: user.id } },
      select: { id: true },
    });
    if (other) {
      return clearCookie(
        NextResponse.json({
          status: 'error',
          error: 'Bu Telegram akkaunt boshqa foydalanuvchiga ulangan',
        })
      );
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { telegramId: request.telegramId },
    });
    return clearCookie(NextResponse.json({ status: 'linked' }));
  }

  // Ro'yxatdan o'tish: Telegram hali hech kimga ulanmagan, bot orqali raqam tasdiqlangan
  const byTelegram = await prisma.user.findFirst({
    where: { telegramId: request.telegramId },
    select: { id: true },
  });
  if (!byTelegram && request.phone) {
    const user = await registerByPhone(request);
    if ('error' in user) return clearCookie(NextResponse.json({ status: 'error', error: user.error }));
    const mismatch = await botMismatch(request.botCenterId, user, appOrigin(req), request.purpose);
    if (mismatch) return clearCookie(NextResponse.json({ status: 'error', error: mismatch }));
    if (!user.isActive) {
      return clearCookie(
        NextResponse.json({ status: 'error', error: 'Akkauntingiz faolsizlantirilgan' })
      );
    }
    if (await centerBlockedFor(user)) {
      return clearCookie(NextResponse.json({ status: 'error', error: BLOCKED_LOGIN_MESSAGE }));
    }
    const res = NextResponse.json({ status: 'ok', redirect: landingPath(user) });
    clearCookie(res);
    return setSessionCookie(res, user);
  }

  // Kirish oqimi hech qachon yangi akkaunt ochmaydi
  if (!byTelegram && request.purpose !== 'register') {
    return clearCookie(NextResponse.json({ status: 'error', error: NOT_REGISTERED }));
  }
  const user = await findOrCreateSocialUser({
    provider: 'telegram',
    providerId: request.telegramId,
    fullName: request.fullName || request.username || 'Telegram foydalanuvchi',
  });
  const mismatch = await botMismatch(request.botCenterId, user, appOrigin(req), request.purpose);
  if (mismatch) return clearCookie(NextResponse.json({ status: 'error', error: mismatch }));
  if (!user.isActive) {
    return clearCookie(
      NextResponse.json({ status: 'error', error: 'Akkauntingiz faolsizlantirilgan' })
    );
  }
  if (await centerBlockedFor(user)) {
    return clearCookie(NextResponse.json({ status: 'error', error: BLOCKED_LOGIN_MESSAGE }));
  }
  const res = NextResponse.json({ status: 'ok', redirect: landingPath(user) });
  clearCookie(res);
  return setSessionCookie(res, user);
}
