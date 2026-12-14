import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import BranchesManager from '@/components/BranchesManager';

export default async function BranchesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'branches', 'view'))) redirect('/dashboard');

  return <BranchesManager />;
}
