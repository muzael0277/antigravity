import { Inbox } from 'lucide-react';
import { cn } from './cn';

/** Bo'sh ro'yxat/jadval uchun: "Hozircha ma'lumot yo'q" */
export default function EmptyState({
  title = "Hozircha ma'lumot yo'q",
  description,
  icon,
  action,
  compact = false,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'py-6 px-4' : 'py-12 px-6', className)}>
      <span
        className={cn(
          'rounded-2xl bg-surface-3 text-muted flex items-center justify-center mb-3',
          compact ? 'w-10 h-10 [&>svg]:w-5 [&>svg]:h-5' : 'w-12 h-12 [&>svg]:w-6 [&>svg]:h-6'
        )}
        aria-hidden
      >
        {icon ?? <Inbox />}
      </span>
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description && <p className="text-sm text-muted mt-1 max-w-md">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
