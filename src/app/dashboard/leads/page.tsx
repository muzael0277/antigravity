import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import LeadsManager from '@/components/LeadsManager';

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ lead?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'leads', 'view'))) redirect('/dashboard');

  const { lead } = await searchParams;
  const leadId = (Array.isArray(lead) ? lead[0] : lead) || null;
  // key: qidiruvdan boshqa lid tanlansa, ochiq oyna almashadi
  return <LeadsManager key={leadId ?? ''} initialLeadId={leadId} />;
}
