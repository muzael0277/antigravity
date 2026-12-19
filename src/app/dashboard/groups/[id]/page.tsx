import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import GroupProfileView from '@/components/groups/GroupProfileView';

/**
 * Guruh profili. Ko'rish huquqi (`groups view`) shu yerda, har bir bo'lim va guruhning o'zi
 * (o'qituvchi faqat o'z guruhlarini ko'radi) `/api/groups/[id]/profile` da serverda tekshiriladi.
 */
export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'groups', 'view'))) redirect('/dashboard');
  const { id } = await params;
  const { tab } = await searchParams;
  return <GroupProfileView groupId={id} initialTab={Array.isArray(tab) ? tab[0] : tab} />;
}
