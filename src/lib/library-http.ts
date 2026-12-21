import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { LibraryError } from './library-service';

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export interface LibAuth {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  centerId: string;
  isStudent: boolean;
  isParent: boolean;
  /** Katalogni o'qiydi: istalgan xodim roli (o'qituvchi ham), o'quvchi, ota-ona */
  reader: boolean;
  /** Xodim: qarzlar, skaner, o'quvchi profillari (students:view) */
  staff: boolean;
  /** Katalog va berish/qaytarish (students:edit — ADMIN/MANAGER/RECEPTION) */
  manage: boolean;
}

export async function requireLibrary(): Promise<{ l: LibAuth } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  const isStudent = user.role === 'STUDENT', isParent = user.role === 'PARENT';
  const staff = !isStudent && !isParent && (await can(user, 'students', 'view'));
  const manage = staff && (await can(user, 'students', 'edit'));
  return { l: { user, centerId: user.centerId, isStudent, isParent, reader: true, staff, manage } };
}

export async function parentOwnsChild(l: LibAuth, studentId: string) {
  return !!(await prisma.parentStudent.findFirst({ where: { centerId: l.centerId, parentId: l.user.id, studentId }, select: { id: true } }));
}

export async function guarded(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof LibraryError) return fail(e.message, e.status);
    throw e;
  }
}
