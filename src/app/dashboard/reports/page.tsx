import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { REPORTS, roleHasReports } from '@/lib/report-core';
import ReportsCenter from '@/components/reports/ReportsCenter';
import { PageSkeleton } from '@/components/ui/Skeleton';

type SP = Promise<{ report?: string; preset?: string; from?: string; to?: string }>;

async function Gate({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!roleHasReports(user.role)) redirect('/dashboard');
  const checks = await Promise.all(REPORTS.map((r) => can(user, r.perm[0] as never, r.perm[1] as never)));
  if (!checks.some(Boolean)) redirect('/dashboard');
  const sp = await searchParams;
  return <ReportsCenter initial={{ report: sp.report ?? '', preset: sp.preset ?? 'month', from: sp.from ?? '', to: sp.to ?? '' }} />;
}

export default function ReportsPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<PageSkeleton stats={4} />}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}
