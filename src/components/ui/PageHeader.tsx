import { cn } from './cn';

/**
 * Har bir sahifaning sarlavhasi: ikonka, nom, qisqa izoh va o'ng tomonda amallar.
 * Telefonda amallar sarlavha ostiga tushadi.
 */
export default function PageHeader({
  title,
  description,
  icon,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col sm:flex-row sm:items-start justify-between gap-4', className)}>
      <PageTitle title={title} description={description} icon={icon} />
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">{actions}</div>}
    </div>
  );
}

/** Faqat sarlavha qismi (ikonka + nom + izoh), amallar tashqi qatorda bo'lsa. */
export function PageTitle({
  title,
  description,
  icon,
  tone = 'primary',
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const toneCls = {
    primary: 'bg-primary-soft text-primary-ink',
    success: 'bg-success-soft text-success-ink',
    warning: 'bg-warning-soft text-warning-ink',
    danger: 'bg-danger-soft text-danger-ink',
    info: 'bg-info-soft text-info-ink',
  }[tone];
  return (
    <div className="min-w-0">
      <h1 className="text-xl sm:text-2xl font-bold text-fg flex items-center gap-2.5">
        {icon && (
          <span
            className={cn('shrink-0 w-9 h-9 rounded-xl flex items-center justify-center [&>svg]:w-5 [&>svg]:h-5', toneCls)}
            aria-hidden
          >
            {icon}
          </span>
        )}
        <span className="min-w-0">{title}</span>
      </h1>
      {description && <p className="text-sm text-muted mt-1.5 max-w-3xl">{description}</p>}
    </div>
  );
}
