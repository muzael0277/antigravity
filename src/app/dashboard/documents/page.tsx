import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import DocumentsHub from '@/components/documents/DocumentsHub';
import { PageSkeleton } from '@/components/ui/Skeleton';

async function Gate() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role === 'STUDENT' || user.role === 'PARENT') redirect('/dashboard');
  const [issue, view, admin, groups] = await Promise.all([can(user, 'students', 'edit'), can(user, 'students', 'view'), can(user, 'settings', 'edit'), can(user, 'groups', 'view')]);
  if (!issue && !view && !groups) redirect('/dashboard');
  return <DocumentsHub canIssue={issue} canView={view} canAdmin={admin} canGroups={groups} />;
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={<PageSkeleton stats={2} />}>
      <Gate />
    </Suspense>
  );
}
