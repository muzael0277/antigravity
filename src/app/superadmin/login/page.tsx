import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSuperadmin } from '@/lib/platform-auth';
import SuperadminLogin from '@/components/superadmin/SuperadminLogin';

async function Gate() {
  if (await getSuperadmin()) redirect('/superadmin');
  return <SuperadminLogin />;
}

export default function SuperadminLoginPage() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}
