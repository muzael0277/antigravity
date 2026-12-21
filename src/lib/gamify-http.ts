import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { GamifyError } from './gamify-service';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export interface GamifyAuth {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  centerId: string;
  isStudent: boolean;
  isParent: boolean;
  /** Rahbar (kpi:manage — ADMIN/MANAGER): sovg'alar, nishonlar, kurs, so'rovlar */
  manage: boolean;
  isTeacher: boolean;
}

export async function requireGamify(): Promise<{ g: GamifyAuth } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  const manage = user.role !== 'STUDENT' && user.role !== 'PARENT' && (await can(user, 'kpi', 'create'));
  return { g: { user, centerId: user.centerId, isStudent: user.role === 'STUDENT', isParent: user.role === 'PARENT', manage, isTeacher: user.role === 'TEACHER' } };
}
export const staffOnly = (g: GamifyAuth) => !g.isStudent && !g.isParent;

/** O'qituvchi faqat o'z guruhlari o'quvchilariga ball bera oladi; rahbar — hammasiga */
export async function canTouchStudent(g: GamifyAuth, studentId: string): Promise<boolean> {
  const s = await prisma.user.findFirst({ where: { id: studentId, centerId: g.centerId, role: 'STUDENT' }, select: { id: true } });
  if (!s) return false;
  if (g.manage) return true;
  if (!g.isTeacher) return false;
  return !!(await prisma.groupStudent.findFirst({ where: { centerId: g.centerId, studentId, group: { teacherId: g.user.id } }, select: { id: true } }));
}

/** Ota-ona uchun: farzandi bo'lsa true */
export async function parentOwnsChild(g: GamifyAuth, studentId: string) {
  return !!(await prisma.parentStudent.findFirst({ where: { centerId: g.centerId, parentId: g.user.id, studentId }, select: { id: true } }));
}

export async function guarded(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GamifyError) return fail(e.message, e.status);
    throw e;
  }
}
export { fail };
