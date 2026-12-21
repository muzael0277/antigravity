import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import ExamResults from '@/components/exam-results/ExamResults';
import { PageSkeleton } from '@/components/ui/Skeleton';

async function Gate() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role === 'STUDENT' || user.role === 'PARENT') redirect('/dashboard');
  if (!(await can(user, 'tests', 'view'))) redirect('/dashboard');
  const [create, edit, archive, exp] = await Promise.all([
    can(user, 'tests', 'create'),
    can(user, 'tests', 'edit'),
    can(user, 'tests', 'archive'),
    can(user, 'reports', 'view'),
  ]);
  return <ExamResults perms={{ create, edit, archive, export: exp }} />;
}

export default function ExamResultsPage() {
  return (
    <Suspense fallback={<PageSkeleton stats={2} />}>
      <Gate />
    </Suspense>
  );
}
