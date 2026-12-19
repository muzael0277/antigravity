import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import TrialsManager from '@/components/TrialsManager';

export default async function TrialsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'leads', 'view'))) redirect('/dashboard');

  return <TrialsManager />;
}
