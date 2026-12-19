import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { can } from '@/lib/permissions';
import DebtorsManager from '@/components/DebtorsManager';
import { canEnterOpeningDebts } from '@/lib/opening-debt-access';

export default async function DebtorsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  await ensureStudentCodesSafe(user.centerId);
  if (!(await can(user, 'debtors', 'view'))) redirect('/dashboard');

  return (
    <DebtorsManager
      canManage={await can(user, 'debtors', 'edit')}
      canImport={await canEnterOpeningDebts(user)}
      canRemind={(await can(user, 'debtors', 'edit')) && (await can(user, 'messages', 'create'))}
    />
  );
}
