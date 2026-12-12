import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import ChatManager from '@/components/ChatManager';

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!hasPermission(user.role, 'chat:use')) redirect('/dashboard');

  return <ChatManager />;
}
