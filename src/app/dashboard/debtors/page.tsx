import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import DebtorsManager from '@/components/DebtorsManager';

export default async function DebtorsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'debtors', 'view'))) redirect('/dashboard');

  return <DebtorsManager canManage={(await can(user, 'debtors', 'edit'))} />;
}
