import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import AssignmentsManager from '@/components/AssignmentsManager';

export default async function AssignmentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!(await can(user, 'tests', 'view'))) redirect('/dashboard');

  return (
    <AssignmentsManager
      canManage={canWriteAny((await getAccess(user)).matrix, 'tests')}
      isParent={user.role === 'PARENT'}
    />
  );
}
