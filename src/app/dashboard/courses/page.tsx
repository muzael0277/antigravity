import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import CoursesRoomsManager from '@/components/CoursesRoomsManager';

export default async function CoursesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'courses', 'view'))) redirect('/dashboard');

  return <CoursesRoomsManager />;
}
