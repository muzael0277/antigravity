import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can, type Action } from '@/lib/permissions';

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> & { centerId: string };

/**
 * Xabarlar bo'limi huquqi (rollar matritsasi, standart: ADMIN, MANAGER, RECEPTION).
 *  - `action`: "Xabarlar" bo'limidagi amal (view = tarix/shablonlarni ko'rish,
 *    create = yuborish, edit = shablon, archive = shablonni o'chirish);
 *  - `adminOnly`: markaz sozlamalari (`settings.edit`, standart faqat ADMIN):
 *    SMS provayder va avtomatik qoidalar.
 */
export async function requireMessagesUser(
  opts: { adminOnly?: boolean; action?: Action } = {}
): Promise<{ user: CurrentUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { user: null, error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  }
  const allowed = opts.adminOnly
    ? await can(user, 'settings', 'edit')
    : await can(user, 'messages', opts.action ?? 'view');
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
