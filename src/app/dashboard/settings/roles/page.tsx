import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import RolesManager from '@/components/RolesManager';

/** Sozlamalar → Rollar: faqat admin (markaz egasi) */
export default async function RolesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role !== 'ADMIN') redirect('/dashboard');
  return <RolesManager />;
}
