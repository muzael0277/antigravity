import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import { articlesFor } from '@/lib/help-content';
import HelpCenter from '@/components/HelpCenter';

/** Yordam: foydalanuvchi roli va huquqiga mos qo'llanmalar (hamma rol uchun ochiq) */
export default async function HelpPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  const access = await getAccess(user);
  return <HelpCenter articles={articlesFor(user.role, access.matrix)} />;
}
