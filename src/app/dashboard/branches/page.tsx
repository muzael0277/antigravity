import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import BranchesManager from '@/components/BranchesManager';
import CenterInfoCard from '@/components/CenterInfoCard';

export default async function BranchesPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!hasPermission(user.role, 'branches:manage')) redirect('/dashboard');

  const center =
    user.role === 'ADMIN'
      ? await prisma.center.findUnique({
          where: { id: user.centerId },
          select: { name: true, phone: true, address: true },
        })
      : null;

  return (
    <>
      {center && <CenterInfoCard center={center} />}
      <BranchesManager />
    </>
  );
}
