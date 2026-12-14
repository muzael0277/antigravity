import { cn } from './cn';
import type { Tone } from './Badge';

const iconTone: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-fg-2',
  primary: 'bg-primary-soft text-primary-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
};

const valueTone: Record<Tone, string> = {
  neutral: 'text-fg',
  primary: 'text-fg',
  success: 'text-success-ink',
  warning: 'text-warning-ink',
  danger: 'text-danger-ink',
  info: 'text-fg',
};

/** KPI kartochkasi: nom, katta qiymat, ixtiyoriy ikonka va izoh. */
export default function StatCard({
  label,
  value,
  icon,
  tone = 'neutral',
  hint,
  colorValue = false,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: Tone;
  hint?: React.ReactNode;
  /** Qiymatni ham holat rangida ko'rsatish (qarz, foyda...) */
  colorValue?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('bg-surface border border-border rounded-2xl shadow-card p-4 sm:p-5 min-w-0', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted">{label}</p>
        {icon && (
          <span className={cn('shrink-0 w-9 h-9 rounded-xl flex items-center justify-center [&>svg]:w-4.5 [&>svg]:h-4.5', iconTone[tone])} aria-hidden>
            {icon}
          </span>
        )}
      </div>
      <p className={cn('text-xl sm:text-2xl font-bold mt-1 tabular-nums break-words', colorValue ? valueTone[tone] : 'text-fg')}>
        {value}
      </p>
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}

/** KPI kartochkalari panjarasi: telefonda 2 ta, kompyuterda 4 ta ustun. */
export function StatGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4', className)}>{children}</div>;
}
