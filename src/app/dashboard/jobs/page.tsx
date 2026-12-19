import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import JobsMonitor from '@/components/JobsMonitor';

export default async function JobsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'finance', 'view'))) redirect('/dashboard');

  return <JobsMonitor canRetry={await can(user, 'finance', 'create')} />;
}
