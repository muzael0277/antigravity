import { getCurrentUser } from '@/lib/auth';
import { canUseAiChat } from '@/lib/content-core';

/** AI chat API uchun: admin yoki marketing, markazi bo'lishi shart */
export async function requireAiChatUser() {
  const user = await getCurrentUser();
  return user && user.centerId && canUseAiChat(user.role) ? user : null;
}
