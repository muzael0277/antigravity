import { NextResponse } from 'next/server';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { ArchiveError } from './archive-service';

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

type User = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Xodim (o'quvchi/ota-ona emas). `admin` — settings:edit */
export async function requireArchive(): Promise<{ user: User; centerId: string; admin: boolean } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  if (user.role === 'STUDENT' || user.role === 'PARENT') return { res: fail("Huquq yo'q", 403) };
  return { user, centerId: user.centerId, admin: await can(user, 'settings', 'edit') };
}

export async function guarded(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ArchiveError) return fail(e.message, e.status);
    throw e;
  }
}
