import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import PlanManager from '@/components/PlanManager';

/** Sozlamalar → Tarif: faqat admin (markaz egasi) */
export default async function PlanPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role !== 'ADMIN') redirect('/dashboard');
  return <PlanManager />;
}
