import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import MessagesManager from '@/components/MessagesManager';

export default async function MessagesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'messages:send')) redirect('/dashboard');

  return <MessagesManager isAdmin={user.role === 'ADMIN'} />;
}
