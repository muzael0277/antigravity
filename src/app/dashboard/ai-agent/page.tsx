import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import AiAgentManager from '@/components/AiAgentManager';

/** AI agent boshqaruvi: faqat bosh admin */
export default async function AiAgentPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role !== 'ADMIN') redirect('/dashboard');
  return <AiAgentManager />;
}
