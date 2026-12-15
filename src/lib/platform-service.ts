import { prisma } from '@/lib/prisma';
import { isPlatformAdminContact } from '@/lib/plans';

export type PlatformAction =
  | 'BLOCK'
  | 'UNBLOCK'
  | 'SCHEDULE_DELETE'
  | 'RESTORE'
  | 'DELETE'
  | 'SET_PLAN'
  | 'USER_BLOCK'
  | 'USER_UNBLOCK'
  | 'INVOICE_PAID'
  | 'INVOICE_CANCELLED'
  | 'LOGIN';

export async function logPlatform(
  actor: { id: string; fullName: string | null },
  entry: { action: PlatformAction; centerId?: string | null; centerName?: string | null; summary: string }
) {
  await prisma.platformLog
    .create({
      data: {
        actorId: actor.id,
        actorName: actor.fullName,
        action: entry.action,
        centerId: entry.centerId ?? null,
        centerName: entry.centerName ?? null,
        summary: entry.summary.slice(0, 500),
      },
    })
    .catch((e) => console.error('Platform log error:', e));
}

/** Markazda platforma egasi (PLATFORM_ADMINS) bormi: bunday markazni bloklab yoki o'chirib bo'lmaydi */
export async function centerHasPlatformAdmin(centerId: string): Promise<boolean> {
  const users = await prisma.user.findMany({
    where: { centerId, OR: [{ phone: { not: null } }, { email: { not: null } }] },
    select: { phone: true, email: true },
  });
  return users.some((u) => isPlatformAdminContact(u));
}
