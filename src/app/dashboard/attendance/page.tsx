import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import AttendanceManager from '@/components/AttendanceManager';

export default async function AttendancePage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'attendance:mark')) redirect('/dashboard');

  return <AttendanceManager />;
}
