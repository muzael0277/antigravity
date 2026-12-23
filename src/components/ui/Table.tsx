import { cn } from './cn';
import EmptyState from './EmptyState';
import { Skeleton } from './Skeleton';

/**
 * Jadval qobig'i: kartochka + gorizontal aylantirish (telefonda jadval sig'masa).
 * <Table><THead><tr><TH>..</TH></tr></THead><tbody className={tbodyClass}>..</tbody></Table>
 */
export function Table({
  className,
  minWidth = 640,
  caption,
  children,
}: {
  className?: string;
  /** Telefonda shu kenglikdan tor bo'lsa, gorizontal aylantiriladi (px) */
  minWidth?: number;
  caption?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('bg-surface border border-border rounded-2xl shadow-card overflow-hidden', className)}>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm text-left" style={{ minWidth }}>
          {caption && <caption className="sr-only">{caption}</caption>}
          {children}
        </table>
      </div>
    </div>
  );
}

export function THead({ children }: { children: React.ReactNode }) {
  return (
    <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
      {children}
    </thead>
  );
}

export function TH({ className, children, ...rest }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th scope="col" className={cn('px-4 py-3 font-semibold whitespace-nowrap', className)} {...rest}>
      {children}
    </th>
  );
}

export function TD({ className, children, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('px-4 py-3 align-middle', className)} {...rest}>
      {children}
    </td>
  );
}

export const tbodyClass = 'divide-y divide-border-subtle';
export const trClass = 'hover:bg-surface-2 transition-colors';

/** Bo'sh jadval qatori */
export function TableEmpty({
  colSpan,
  title,
  description,
  icon,
}: {
  colSpan: number;
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <EmptyState compact title={title} description={description} icon={icon} />
      </td>
    </tr>
  );
}

/** Yuklanayotgan jadval qatorlari */
export function TableLoading({ colSpan, rows = 5 }: { colSpan: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} aria-hidden>
          <td colSpan={colSpan} className="px-4 py-2.5">
            <Skeleton className="h-6 w-full rounded-lg" />
          </td>
        </tr>
      ))}
    </>
  );
}
