import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import PortalView from '@/components/PortalView';

export default async function StudentPortalPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'student:portal')) redirect('/dashboard');

  return <PortalView mode="student" />;
}
