import { can } from '@/lib/permissions';

type AccessUser = Parameters<typeof can>[0] & { role: string };

/**
 * Eski qarz kiritish (bitta yoki Excel'dan) faqat markaz egasi (ADMIN) uchun, va unda Moliya
 * bo'limida "qo'shish" huquqi bo'lishi kerak. Boshqa rollar (qabulxona, buxgalter) kirita olmaydi.
 */
export async function canEnterOpeningDebts(user: AccessUser): Promise<boolean> {
  return user.role === 'ADMIN' && (await can(user, 'finance', 'create'));
}
