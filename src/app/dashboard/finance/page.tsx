import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import FinanceManager from '@/components/FinanceManager';

export default async function FinancePage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'finance', 'view'))) redirect('/dashboard');

  return <FinanceManager canManage={canWriteAny((await getAccess(user)).matrix, 'finance')} />;
}
