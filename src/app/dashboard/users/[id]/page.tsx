import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import StudentProfile from '@/components/StudentProfile';

/** O'quvchi profili: balans, to'lovlar, hisoblangan qarzdorliklar, muzlatish va shaxsiy narx */
export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'finance:view')) redirect('/dashboard');
  const { id } = await params;

  return <StudentProfile studentId={id} canManage={hasPermission(user.role, 'finance:manage')} />;
}
