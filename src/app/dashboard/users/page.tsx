import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAccess, rolesUserCanManage } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import UsersManager from '@/components/UsersManager';
import ParentLinksCard from '@/components/ParentLinksCard';

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    redirect('/login');
  }

  const access = await getAccess(user);
  if (!access.can('students', 'view') && !access.can('staff', 'view')) {
    redirect('/dashboard');
  }

  const [creatableRoles, editableRoles] = await Promise.all([
    rolesUserCanManage(user, 'create'),
    rolesUserCanManage(user, 'edit'),
  ]);
  // Maxsus rolni faqat ADMIN biriktiradi (Sozlamalar → Rollar)
  const customRoles =
    user.role === 'ADMIN'
      ? await prisma.customRole.findMany({
          where: { centerId: user.centerId, archivedAt: null },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        })
      : null;

  return (
    <div className="space-y-8">
      <UsersManager
        creatableRoles={creatableRoles}
        editableRoles={editableRoles}
        customRoles={customRoles}
        currentUserId={user.id}
      />
      {access.can('students', 'edit') && <ParentLinksCard />}
    </div>
  );
}
