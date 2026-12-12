import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import PortalView from '@/components/PortalView';

export default async function ParentPortalPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'parent:portal')) redirect('/dashboard');

  return <PortalView mode="parent" />;
}
