import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import KpiManager from '@/components/KpiManager';

export default async function KpiPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!hasPermission(user.role, 'kpi:view')) redirect('/dashboard');

  return <KpiManager canManage={hasPermission(user.role, 'kpi:manage')} />;
}
