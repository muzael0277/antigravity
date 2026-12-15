import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isPlatformAdminContact } from '@/lib/plans';

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Platforma egasi (PLATFORM_ADMINS dagi telefon yoki email) ekanini tekshiradi */
export async function isPlatformAdmin(user: CurrentUser | null): Promise<boolean> {
  if (!user) return false;
  return isPlatformAdminContact({ phone: user.phone, email: user.email });
}

export async function requirePlatformAdmin(): Promise<
  { user: CurrentUser; error: null } | { user: null; error: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) return { user: null, error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  if (!(await isPlatformAdmin(user))) {
    return { user: null, error: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  }
  return { user, error: null };
}
