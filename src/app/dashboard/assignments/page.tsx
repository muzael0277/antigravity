import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import AssignmentsManager from '@/components/AssignmentsManager';

export default async function AssignmentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!hasPermission(user.role, 'assignments:view')) redirect('/dashboard');

  return (
    <AssignmentsManager
      canManage={hasPermission(user.role, 'assignments:manage')}
      isParent={user.role === 'PARENT'}
    />
  );
}
