import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import LeadsManager from '@/components/LeadsManager';

export default async function LeadsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'leads', 'view'))) redirect('/dashboard');

  return <LeadsManager />;
}
