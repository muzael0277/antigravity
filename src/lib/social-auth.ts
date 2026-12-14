import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, signToken } from '@/lib/auth';

/** Saytning tashqi manzili (OAuth redirect_uri uchun). APP_URL berilsa, o'sha ishlatiladi. */
export function appOrigin(req: NextRequest): string {
  const fromEnv = process.env.APP_URL?.trim().replace(/\/+$/, '');
  return fromEnv || req.nextUrl.origin;
}

type SocialUser = {
  id: string;
  role: import('@prisma/client').Role;
  centerId: string | null;
  isActive: boolean;
  sessionVersion?: number | null;
};

/**
 * Ijtimoiy tarmoq orqali kirgan foydalanuvchini topish yoki yangi (markazsiz ADMIN) yaratish.
 * Yangi foydalanuvchi keyin /onboarding/create-center da o'z markazini ochadi.
 */
export async function findOrCreateSocialUser(opts: {
  provider: 'google' | 'telegram';
  providerId: string;
  fullName: string;
  /** Faqat tasdiqlangan email (Google) — mavjud akkauntga bog'lash uchun */
  verifiedEmail?: string | null;
}): Promise<SocialUser> {
  const select = {
    id: true,
    role: true,
    centerId: true,
    isActive: true,
    sessionVersion: true,
  } as const;
  const idField = opts.provider === 'google' ? 'googleId' : 'telegramId';

  const existing = await prisma.user.findFirst({
    where: { [idField]: opts.providerId },
    select,
  });
  if (existing) return existing;

  if (opts.verifiedEmail) {
    const byEmail = await prisma.user.findUnique({
      where: { email: opts.verifiedEmail },
      select,
    });
    if (byEmail) {
      return prisma.user.update({
        where: { id: byEmail.id },
        data: { [idField]: opts.providerId },
        select,
      });
    }
  }

  return prisma.user.create({
    data: {
      fullName: opts.fullName.trim().slice(0, 120) || 'Foydalanuvchi',
      email: opts.verifiedEmail || null,
      role: 'ADMIN',
      [idField]: opts.providerId,
    },
    select,
  });
}

/** Sessiya cookie sini o'rnatish */
export async function setSessionCookie(res: NextResponse, user: SocialUser) {
  const token = await signToken({
    userId: user.id,
    role: user.role,
    centerId: user.centerId,
    sv: user.sessionVersion ?? 0,
  });
  res.cookies.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);
  return res;
}

export function landingPath(user: SocialUser) {
  return user.centerId ? '/dashboard' : '/onboarding/create-center';
}
