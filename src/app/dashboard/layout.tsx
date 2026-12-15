import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import DashboardShell from '@/components/DashboardShell';
import { isPlatformAdmin } from '@/lib/platform-auth';
import DashboardLoading from './loading';

async function AuthenticatedDashboard({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login?expired=1');
  }
  if (!user.centerId) {
    redirect('/onboarding/create-center');
  }

  const [access, platformAdmin] = await Promise.all([getAccess(user), isPlatformAdmin(user)]);
  return (
    <DashboardShell user={user} access={access.matrix} platformAdmin={platformAdmin}>
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="p-8"><DashboardLoading /></div>}>
      <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>
  );
}
