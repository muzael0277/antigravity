import { PageSkeleton } from '@/components/ui/Skeleton';

/** Bo'lim yuklanayotganda: sarlavha, KPI kartochkalar va jadval skeleti */
export default function DashboardLoading() {
  return <PageSkeleton stats={4} />;
}
