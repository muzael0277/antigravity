import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> & { centerId: string };

/** Xabarlar bo'limi: `messages:send` (ADMIN, MANAGER, RECEPTION). `adminOnly` — faqat ADMIN. */
export async function requireMessagesUser(
  opts: { adminOnly?: boolean } = {}
): Promise<{ user: CurrentUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { user: null, error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  }
  const allowed = opts.adminOnly ? user.role === 'ADMIN' : hasPermission(user.role, 'messages:send');
  if (!allowed) {
    return {
      user: null,
      error: NextResponse.json(
        { error: opts.adminOnly ? "Faqat admin o'zgartira oladi" : "Huquq yo'q" },
        { status: 403 }
      ),
    };
  }
  return { user: user as CurrentUser, error: null };
}
