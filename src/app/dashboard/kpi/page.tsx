import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import KpiManager from '@/components/KpiManager';

export default async function KpiPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!(await can(user, 'kpi', 'view'))) redirect('/dashboard');

  return <KpiManager canManage={(await can(user, 'kpi', 'create'))} />;
}
