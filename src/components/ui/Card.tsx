import { cn } from './cn';

/** Oq (qorong'ida to'q) kartochka: barcha bo'limlar uchun asosiy konteyner. */
export function Card({
  className,
  padded = true,
  as: Tag = 'div',
  children,
  ...rest
}: React.HTMLAttributes<HTMLElement> & { padded?: boolean; as?: 'div' | 'section' | 'article' }) {
  return (
    <Tag
      className={cn('bg-surface border border-border rounded-2xl shadow-card', padded && 'p-5', className)}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Kartochka sarlavhasi: nom, izoh va o'ng tomonda amallar. */
export function CardHeader({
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
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-fg flex items-center gap-2">
          {icon}
          {title}
        </h2>
        {description && <p className="text-sm text-muted mt-0.5">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export default Card;
