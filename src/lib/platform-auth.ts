import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { SUPERADMIN_COOKIE_NAME, verifySuperadminToken } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { isPlatformAdminContact } from '@/lib/plans';
import { centerIsOpen } from '@/lib/platform-core';

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Platforma egasi (PLATFORM_ADMINS dagi telefon yoki email) ekanini tekshiradi */
export async function isPlatformAdmin(user: CurrentUser | null): Promise<boolean> {
  if (!user) return false;
  return isPlatformAdminContact({ phone: user.phone, email: user.email });
}

export interface SuperadminActor {
  id: string;
  fullName: string;
  phone: string;
}

/**
 * Superadmin paneli sessiyasi: alohida cookie, Telegram orqali tasdiqlangan raqam.
 * Raqam hozir ham PLATFORM_ADMINS ichida bo'lishi shart — ro'yxatdan olib tashlansa, kirish darhol yopiladi.
 */
export async function getSuperadmin(): Promise<SuperadminActor | null> {
  const token = (await cookies()).get(SUPERADMIN_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifySuperadminToken(token);
  if (!session || !isPlatformAdminContact({ phone: session.phone, email: null })) return null;
  return { id: `superadmin:${session.phone}`, fullName: session.name, phone: session.phone };
}

/** Superadmin API'lari uchun: faqat superadmin paneli sessiyasi (CRM sessiyasi yetmaydi) */
export async function requirePlatformAdmin(): Promise<
  { user: SuperadminActor; error: null } | { user: null; error: NextResponse }
> {
  const actor = await getSuperadmin();
  if (!actor) return { user: null, error: NextResponse.json({ error: 'Superadmin panelga qayta kiring' }, { status: 401 }) };
  return { user: actor, error: null };
}

/** Markazi bloklangan yoki o'chirishga qo'yilgan foydalanuvchi kira olmaydi (platforma egasidan tashqari) */
export async function centerBlockedFor(user: { id: string; centerId: string | null }): Promise<boolean> {
  if (!user.centerId) return false;
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { phone: true, email: true, center: { select: { blockedAt: true, deleteAfter: true } } },
  });
  if (!row?.center || centerIsOpen(row.center)) return false;
  return !isPlatformAdminContact({ phone: row.phone, email: row.email });
}
