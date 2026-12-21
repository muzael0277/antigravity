import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import StudentLibrary from '@/components/library/StudentLibrary';
import LibraryAdmin from '@/components/library/LibraryAdmin';
import { PageSkeleton } from '@/components/ui/Skeleton';

async function Gate() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (user.role === 'STUDENT' || user.role === 'PARENT') return <StudentLibrary isParent={user.role === 'PARENT'} />;
  const staff = await can(user, 'students', 'view');
  const manage = staff && (await can(user, 'students', 'edit'));
  const settings = await can(user, 'settings', 'edit');
  return <LibraryAdmin staff={staff} manage={manage} canSettings={settings} />;
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<PageSkeleton stats={2} />}>
      <Gate />
    </Suspense>
  );
}
