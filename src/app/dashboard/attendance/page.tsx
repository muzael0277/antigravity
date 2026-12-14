import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import AttendanceManager from '@/components/AttendanceManager';

export default async function AttendancePage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'attendance', 'view'))) redirect('/dashboard');

  return <AttendanceManager />;
}
