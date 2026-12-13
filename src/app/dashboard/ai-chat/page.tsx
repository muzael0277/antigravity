import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { canUseAiChat } from '@/lib/content-core';
import AiChatManager from '@/components/AiChatManager';

export default async function AiChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!canUseAiChat(user.role)) redirect('/dashboard');
  return <AiChatManager />;
}
