import { cn } from './cn';

/** Yuklanayotgan joy uchun kulrang blok */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton-shimmer rounded-xl', className)} aria-hidden />;
}

/** Sahifa yuklanishi: sarlavha, KPI kartochkalar va jadval (loading.tsx uchun) */
export function PageSkeleton({ stats = 3, variant = 'table' }: { stats?: number; variant?: 'table' | 'cards' }) {
  return (
    <div className="space-y-6" role="status" aria-live="polite">
      <span className="sr-only">Yuklanmoqda...</span>
      <div className="flex items-center gap-3">
        <Skeleton className="w-9 h-9" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-3.5 w-72 max-w-[60vw]" />
        </div>
      </div>
      {stats > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: stats }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      )}
      {variant === 'table' ? (
        <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
          <Skeleton className="h-10 w-full" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))}
        </div>
      )}
    </div>
  );
}

export default Skeleton;
