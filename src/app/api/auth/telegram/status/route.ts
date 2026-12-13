import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { findOrCreateSocialUser, landingPath, setSessionCookie } from '@/lib/social-auth';

const COOKIE = 'tg_req';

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

  const user = await findOrCreateSocialUser({
    provider: 'telegram',
    providerId: request.telegramId,
    fullName: request.fullName || request.username || 'Telegram foydalanuvchi',
  });
  if (!user.isActive) {
    return clearCookie(
      NextResponse.json({ status: 'error', error: 'Akkauntingiz faolsizlantirilgan' })
    );
  }
  const res = NextResponse.json({ status: 'ok', redirect: landingPath(user) });
  clearCookie(res);
  return setSessionCookie(res, user);
}
