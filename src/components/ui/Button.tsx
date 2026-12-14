import { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'soft';
export type ButtonSize = 'sm' | 'md' | 'icon';

const base =
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition cursor-pointer select-none disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary hover:bg-primary-hover text-white shadow-sm',
  secondary: 'bg-surface border border-border text-fg-2 hover:bg-surface-2 hover:text-fg',
  ghost: 'text-fg-2 hover:bg-surface-3 hover:text-fg',
  danger: 'bg-danger hover:bg-danger-hover text-white shadow-sm',
  success: 'bg-success hover:bg-success-hover text-white shadow-sm',
  soft: 'bg-primary-soft text-primary-ink hover:bg-primary-soft/70 border border-primary-line',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2.5 text-sm',
  icon: 'p-2 text-sm',
};

/** Link yoki <a> uchun ham bir xil ko'rinish: className={buttonClass('secondary')} */
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra?: string) {
  return cn(base, variants[variant], sizes[size], extra);
}

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Chap tomondagi ikonka (lucide) */
  icon?: React.ReactNode;
};

/** Umumiy tugma. Faqat ikonka bo'lsa `aria-label` bering. */
const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, type = 'button', disabled, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export default Button;
