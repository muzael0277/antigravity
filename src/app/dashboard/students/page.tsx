import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAccess, rolesUserCanManage } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import StudentsManager from '@/components/student/StudentsManager';

/** O'quvchilar bo'limi: ro'yxat, filtrlar va yangi o'quvchi qo'shish. "Jamoa va Foydalanuvchilar" saqlanadi. */
export default async function StudentsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');

  const access = await getAccess(user);
  if (!access.can('students', 'view')) redirect('/dashboard');

  const [createRoles, branches] = await Promise.all([
    rolesUserCanManage(user, 'create'),
    prisma.branch.findMany({
      where: { centerId: user.centerId },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }),
  ]);

  return (
    <StudentsManager
      branches={branches}
      centerName={user.center?.name ?? ''}
      canCreate={createRoles.includes('STUDENT')}
      canManageFields={access.can('settings', 'edit')}
    />
  );
}
