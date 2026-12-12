import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import CoursesRoomsManager from '@/components/CoursesRoomsManager';

export default async function CoursesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'groups:manage')) redirect('/dashboard');

  return <CoursesRoomsManager />;
}
