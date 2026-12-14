import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import LeadsManager from '@/components/LeadsManager';

export default async function LeadsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'leads', 'view'))) redirect('/dashboard');

  return <LeadsManager canManage={canWriteAny((await getAccess(user)).matrix, 'leads')} />;
}
