import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import DebtorsManager from '@/components/DebtorsManager';

export default async function DebtorsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'finance:view')) redirect('/dashboard');

  return <DebtorsManager canManage={hasPermission(user.role, 'finance:manage')} />;
}
