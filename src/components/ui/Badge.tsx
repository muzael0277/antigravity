import { cn } from './cn';

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export const toneSoft: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-fg-2 border-border',
  primary: 'bg-primary-soft text-primary-ink border-primary-line',
  success: 'bg-success-soft text-success-ink border-success-line',
  warning: 'bg-warning-soft text-warning-ink border-warning-line',
  danger: 'bg-danger-soft text-danger-ink border-danger-line',
  info: 'bg-info-soft text-info-ink border-info-line',
};

const dot: Record<Tone, string> = {
  neutral: 'bg-muted',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

/** Kichik yorliq (holat, rol, manba). */
export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap',
        toneSoft[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/** Nuqtali holat yorlig'i: "Faol", "Qarzdor", "To'langan"... */
export function StatusPill({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <Badge tone={tone}>
      <span className={cn('w-1.5 h-1.5 rounded-full', dot[tone])} aria-hidden />
      {children}
    </Badge>
  );
}

export default Badge;
