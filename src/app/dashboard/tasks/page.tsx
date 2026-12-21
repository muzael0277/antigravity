import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import TaskBoard from '@/components/tasks/TaskBoard';
import { PageSkeleton } from '@/components/ui/Skeleton';

async function Gate() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role === 'STUDENT' || user.role === 'PARENT') redirect('/dashboard');
  return <TaskBoard />;
}

export default function TasksPage() {
  return (
    <Suspense fallback={<PageSkeleton stats={2} />}>
      <Gate />
    </Suspense>
  );
}
