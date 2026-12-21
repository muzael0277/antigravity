import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { roleHasAnalytics } from '@/lib/analytics-core';
import AnalyticsCenter from '@/components/analytics/AnalyticsCenter';
import { PageSkeleton } from '@/components/ui/Skeleton';

type SP = Promise<{ tab?: string; preset?: string; from?: string; to?: string; branchId?: string }>;

async function Gate({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  // Tahlil markazi xodimlar uchun; o'qituvchi/portal rollari o'z bosh sahifasida qoladi. Tablar huquqqa qarab API'da yana tekshiriladi.
  if (!roleHasAnalytics(user.role)) redirect('/dashboard');
  const sections = ['students', 'finance', 'leads', 'attendance', 'groups', 'kpi'] as const;
  const checks = await Promise.all(sections.map((s) => can(user, s, 'view')));
  if (!checks.some(Boolean)) redirect('/dashboard');
  const sp = await searchParams;
  return <AnalyticsCenter initial={{ tab: sp.tab ?? '', preset: sp.preset ?? 'month', from: sp.from ?? '', to: sp.to ?? '', branchId: sp.branchId ?? '' }} />;
}

export default function AnalyticsPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<PageSkeleton stats={4} />}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}
