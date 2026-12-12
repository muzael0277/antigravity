import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import FinanceManager from '@/components/FinanceManager';

export default async function FinancePage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'finance:view')) redirect('/dashboard');

  return <FinanceManager canManage={hasPermission(user.role, 'finance:manage')} />;
}
