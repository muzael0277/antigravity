import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import LeadsManager from '@/components/LeadsManager';

export default async function LeadsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'leads:view')) redirect('/dashboard');

  return <LeadsManager canManage={hasPermission(user.role, 'leads:manage')} />;
}
