import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { canManageSalaries, canOpenPayroll, canViewAllPayroll } from '@/lib/salary';
import SalariesManager from '@/components/SalariesManager';

export default async function SalariesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!canOpenPayroll(user.role)) redirect('/dashboard');

  return (
    <SalariesManager
      canManage={canManageSalaries(user.role)}
      ownOnly={!canViewAllPayroll(user.role)}
      selfId={user.id}
    />
  );
}
