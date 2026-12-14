import { getCurrentUser } from '@/lib/auth';
import { can, type Action } from '@/lib/permissions';

/**
 * AI chat API uchun: "AI chat (kontent)" bo'limi huquqi (standart: admin va marketing),
 * markazi bo'lishi shart.
 */
export async function requireAiChatUser(action: Action = 'view') {
  const user = await getCurrentUser();
  return user && user.centerId && (await can(user, 'aiChat', action)) ? user : null;
}
