import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import {
  AUTH_COOKIE_NAME,
  AUTH_COOKIE_OPTIONS,
  type SessionPayload,
  signToken,
  verifyToken,
} from './session';
import { isPlatformAdminContact } from './plans';
import { centerIsOpen, shouldTouchSeen } from './platform-core';

export { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, signToken, verifyToken };
export type { SessionPayload };

// Parolni xavfsiz shifrlash
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

// Kiritilgan parolni bazadagi shifr bilan solishtirish
export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// Cookie'dan joriy sessiyani olish (Next.js 16 async cookies)
export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyToken(token);
}

// Bazadan joriy foydalanuvchining to'liq ma'lumotini olish
export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      centerId: true,
      branchId: true,
      isActive: true,
      sessionVersion: true,
      telegramId: true,
      createdAt: true,
      lastSeenAt: true,
      center: {
        select: {
          id: true,
          name: true,
          slug: true,
          phone: true,
          blockedAt: true,
          deleteAfter: true,
        },
      },
      branch: {
        select: {
          id: true,
          name: true,
          isMain: true,
        },
      },
    },
  });

  if (!user || !user.isActive) return null;
  if ((session.sv ?? 0) !== (user.sessionVersion ?? 0)) return null;
  // Platforma egasi bloklagan markaz foydalanuvchilari kira olmaydi (platforma egasining o'zidan tashqari)
  if (user.center && !centerIsOpen(user.center) && !isPlatformAdminContact({ phone: user.phone, email: user.email })) {
    return null;
  }
  // Oxirgi faollik (platforma egasi faol bo'lmagan markazlarni ko'rishi uchun), 10 daqiqada bir marta
  if (shouldTouchSeen(user.lastSeenAt)) {
    const now = new Date();
    prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: now } }).catch(() => undefined);
    if (user.centerId) {
      prisma.center.update({ where: { id: user.centerId }, data: { lastActiveAt: now } }).catch(() => undefined);
    }
  }
  return user;
}
