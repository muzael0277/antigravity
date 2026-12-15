import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSuperadmin } from '@/lib/platform-auth';
import SuperadminPanel from '@/components/superadmin/SuperadminPanel';

async function Gate() {
  const admin = await getSuperadmin();
  if (!admin) redirect('/superadmin/login');
  return <SuperadminPanel name={admin.fullName} phone={admin.phone} />;
}

/** Alohida superadmin paneli (CRM kabinetidan tashqarida, o'z sessiyasi bilan) */
export default function SuperadminPage() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}
