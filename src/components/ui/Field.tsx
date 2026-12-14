import { forwardRef, useId } from 'react';
import { cn } from './cn';

/** Barcha kiritish maydonlari uchun bitta uslub */
export const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm text-fg outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:bg-surface-2 disabled:text-muted';

/**
 * Yorliq + maydon + izoh/xato. Bola elementga `id` avtomatik beriladi
 * (render-prop orqali): <Field label="Ism">{(id) => <Input id={id} />}</Field>
 */
export function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: (id: string, describedBy: string | undefined) => React.ReactNode;
}) {
  const id = useId();
  const hintId = hint || error ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-fg-2 mb-1">
        {label}
        {required && <span className="text-danger-ink"> *</span>}
      </label>
      {children(id, hintId)}
      {error ? (
        <p id={hintId} role="alert" className="mt-1 text-xs text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(inputClass, className)} {...rest} />;
  }
);

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <select ref={ref} className={cn(inputClass, 'pr-8', className)} {...rest}>
        {children}
      </select>
    );
  }
);

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} className={cn(inputClass, 'resize-y', className)} {...rest} />;
  }
);
