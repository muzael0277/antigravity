import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import MessagesManager from '@/components/MessagesManager';

export default async function MessagesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'messages', 'view'))) redirect('/dashboard');

  return <MessagesManager isAdmin={user.role === 'ADMIN'} />;
}
