import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> & { centerId: string };

/** AI agent sozlamalari: faqat markazning bosh admini (ADMIN) */
export async function requireCenterAdmin(): Promise<
  { user: CurrentUser; error: null } | { user: null; error: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { user: null, error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  }
  if (user.role !== 'ADMIN') {
    return { user: null, error: NextResponse.json({ error: 'Faqat bosh admin uchun' }, { status: 403 }) };
  }
  return { user: user as CurrentUser, error: null };
}
