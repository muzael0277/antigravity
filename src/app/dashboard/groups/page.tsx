import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import GroupsManager from '@/components/GroupsManager';

export default async function GroupsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'groups:view')) redirect('/dashboard');

  return <GroupsManager canManage={hasPermission(user.role, 'groups:manage')} />;
}
