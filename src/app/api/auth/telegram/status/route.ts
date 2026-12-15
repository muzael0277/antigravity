import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { appOrigin, findOrCreateSocialUser, landingPath, setSessionCookie } from '@/lib/social-auth';
import { centerLoginPath, ownCenterBotFor } from '@/lib/telegram';
import { phoneVariants } from '@/lib/telegram-bot';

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
  return prisma.user.create({
    data: {
      fullName: (request.fullName || request.username || 'Foydalanuvchi').trim().slice(0, 120),
      phone,
      role: 'ADMIN',
      telegramId,
    },
    select: userSelect,
  });
}

/**
 * Kim qaysi bot orqali kira oladi:
 *  - markaz boti — faqat shu markaz foydalanuvchilari;
 *  - platforma boti — markaz egalari; markazida o'z boti bo'lgan xodim/o'quvchi o'sha botga yo'naltiriladi.
 */
async function botMismatch(
  botCenterId: string | null,
  user: { role: string; centerId: string | null },
  origin: string
): Promise<string | null> {
  if (botCenterId) {
    return user.centerId === botCenterId
      ? null
      : 'Bu Telegram akkaunt boshqa o‘quv markaziga ulangan. Administratorga murojaat qiling.';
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
    const mismatch = await botMismatch(request.botCenterId, user, appOrigin(req));
    if (mismatch) return clearCookie(NextResponse.json({ status: 'error', error: mismatch }));
    if (!user.isActive) {
      return clearCookie(
        NextResponse.json({ status: 'error', error: 'Akkauntingiz faolsizlantirilgan' })
      );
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
  const mismatch = await botMismatch(request.botCenterId, user, appOrigin(req));
  if (mismatch) return clearCookie(NextResponse.json({ status: 'error', error: mismatch }));
  if (!user.isActive) {
    return clearCookie(
      NextResponse.json({ status: 'error', error: 'Akkauntingiz faolsizlantirilgan' })
    );
  }
  const res = NextResponse.json({ status: 'ok', redirect: landingPath(user) });
  clearCookie(res);
  return setSessionCookie(res, user);
}
