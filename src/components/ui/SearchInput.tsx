import { Search } from 'lucide-react';
import { cn } from './cn';
import { inputClass } from './Field';

/** Qidiruv maydoni (ikonka bilan). `label` ekran o'quvchilar uchun majburiy. */
export default function SearchInput({
  label,
  className,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
      <input type="search" aria-label={label} className={cn(inputClass, 'pl-10')} {...rest} />
    </div>
  );
}

/** Qidiruv va filtrlar qatori: telefonda ustma-ust, kompyuterda bir qatorda. */
export function FilterBar({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3', className)}>
      {children}
    </div>
  );
}
