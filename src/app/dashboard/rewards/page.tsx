import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import StudentRewards from '@/components/rewards/StudentRewards';
import RewardsAdmin from '@/components/rewards/RewardsAdmin';
import { PageSkeleton } from '@/components/ui/Skeleton';

async function Gate() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role === 'STUDENT' || user.role === 'PARENT') return <StudentRewards isParent={user.role === 'PARENT'} />;
  const manage = await can(user, 'kpi', 'create');
  return <RewardsAdmin manage={manage} canAward={manage || user.role === 'TEACHER'} />;
}

export default function RewardsPage() {
  return (
    <Suspense fallback={<PageSkeleton stats={2} />}>
      <Gate />
    </Suspense>
  );
}
