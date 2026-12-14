import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import AuditLogViewer from '@/components/AuditLogViewer';

export default async function AuditPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'audit', 'view'))) redirect('/dashboard');
  return <AuditLogViewer />;
}
