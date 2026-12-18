import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import StudentProfile from '@/components/StudentProfile';
import { canEnterOpeningDebts } from '@/lib/opening-debt-access';

/** O'quvchi profili: balans, to'lovlar, hisoblangan qarzdorliklar, muzlatish va shaxsiy narx */
export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  await ensureStudentCodesSafe(user.centerId);
  if (!(await can(user, 'finance', 'view'))) redirect('/dashboard');
  const { id } = await params;

  return (
    <StudentProfile
      studentId={id}
      canManage={canWriteAny((await getAccess(user)).matrix, 'finance')}
      canEnterOpening={await canEnterOpeningDebts(user)}
    />
  );
}
