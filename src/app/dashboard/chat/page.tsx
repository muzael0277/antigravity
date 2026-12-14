import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import ChatManager from '@/components/ChatManager';

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!(await can(user, 'chat', 'view'))) redirect('/dashboard');

  return <ChatManager />;
}
