import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getCreatableRoles, hasPermission } from '@/lib/permissions';
import UsersManager from '@/components/UsersManager';
import ParentLinksCard from '@/components/ParentLinksCard';

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    redirect('/login');
  }

  if (!hasPermission(user.role, 'users:view')) {
    redirect('/dashboard');
  }

  const creatableRoles = getCreatableRoles(user.role);
  const canCreate = hasPermission(user.role, 'users:create');

  return (
    <div className="space-y-8">
      <UsersManager creatableRoles={creatableRoles} currentUserId={user.id} />
      {canCreate && <ParentLinksCard />}
    </div>
  );
}
