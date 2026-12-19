import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import { canEnterOpeningDebts } from '@/lib/opening-debt-access';
import { prisma } from '@/lib/prisma';
import StudentProfileView from '@/components/student/StudentProfileView';
import { STUDENT_TABS, type StudentTab } from '@/lib/student-tabs';

/**
 * O'quvchining to'liq profili (15 bo'lim). Ko'rish uchun `students view` yoki `finance view` yetarli:
 * har bir bo'limni ko'rish huquqi serverda alohida tekshiriladi (`/api/students/[id]` javobidagi `tabs`).
 */
export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  const access = await getAccess(user);
  if (!access.can('students', 'view') && !access.can('finance', 'view')) redirect('/dashboard');
  await ensureStudentCodesSafe(user.centerId);
  const { id } = await params;
  const { tab } = await searchParams;
  const wanted = Array.isArray(tab) ? tab[0] : tab;
  const initialTab = (STUDENT_TABS as readonly string[]).includes(wanted ?? '') ? (wanted as StudentTab) : undefined;

  const [branches, canEnterOpening] = await Promise.all([
    prisma.branch.findMany({
      where: { centerId: user.centerId },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }),
    canEnterOpeningDebts(user),
  ]);

  return (
    <StudentProfileView
      studentId={id}
      branches={branches}
      centerName={user.center?.name ?? ''}
      canManageBilling={canWriteAny(access.matrix, 'finance')}
      canEnterOpening={canEnterOpening}
      canViewStudents={access.can('students', 'view')}
      initialTab={initialTab}
    />
  );
}
