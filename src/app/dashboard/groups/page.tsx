import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import GroupsManager from '@/components/GroupsManager';

export default async function GroupsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'groups', 'view'))) redirect('/dashboard');

  return <GroupsManager canManage={canWriteAny((await getAccess(user)).matrix, 'groups')} />;
}
