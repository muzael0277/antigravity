import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import BranchesManager from '@/components/BranchesManager';

export default async function BranchesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'branches:manage')) redirect('/dashboard');

  return <BranchesManager />;
}
