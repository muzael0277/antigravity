'use client';

/**
 * O'quvchilar interfeysi uchun kichik umumiy qismlar: surat/bosh harflar, ma'lumot qatori, qo'shimcha maydon
 * kiritish elementlari va sana/pul ko'rinishi. Boshqa joyda bir xil vazifali komponent yo'q (qidirilgan).
 */
import { useState } from 'react';
import { cn } from '@/components/ui/cn';
import { Input, Select } from '@/components/ui/Field';
import type { FieldDef } from './types';

export const fmtMoney = (n: number) => n.toLocaleString('ru-RU');

/** "2026-03-05" -> "05.03.2026" (boshqa shakl yoki bo'sh bo'lsa chiziqcha) */
export function fmtDate(ymd: string | null | undefined): string {
  return ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}` : '—';
}

/** ISO vaqt -> "05.03.2026" (Toshkent vaqti) */
export function fmtIsoDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?';
}

const SIZES = { sm: 'w-9 h-9 text-xs', md: 'w-12 h-12 text-sm', lg: 'w-24 h-24 text-2xl' } as const;

/** O'quvchi surati; bo'lmasa yoki yuklanmasa bosh harflar */
export function Avatar({ name, url, size = 'sm' }: { name: string; url: string | null; size?: keyof typeof SIZES }) {
  const [broken, setBroken] = useState<string | null>(null);
  const showPhoto = !!url && broken !== url;
  return (
    <span
      className={cn(
        'shrink-0 rounded-full overflow-hidden bg-primary-soft text-primary-ink font-bold flex items-center justify-center select-none',
        SIZES[size]
      )}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="w-full h-full object-cover" onError={() => setBroken(url)} />
      ) : (
        <span aria-hidden>{initials(name)}</span>
      )}
    </span>
  );
}

/** Yorliq: qiymat qatori (ma'lumot kartalarida) */
export function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-3 py-2 border-b border-border-subtle last:border-0">
      <dt className="text-xs font-medium text-muted sm:w-40 shrink-0">{label}</dt>
      <dd className="text-sm text-fg break-words min-w-0">{children}</dd>
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('bg-surface rounded-2xl border border-border shadow-sm overflow-hidden', className)}>
      <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between gap-3">
        <h2 className="font-bold text-fg text-sm">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
      {children}
    </div>
  );
}

export function LoadingBlock() {
  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <span className="sr-only">Yuklanmoqda...</span>
      <div className="h-24 rounded-2xl skeleton-shimmer" />
      <div className="h-40 rounded-2xl skeleton-shimmer" />
    </div>
  );
}

/**
 * Qo'shimcha maydonlar kiritish elementlari (matn, son, sana, ro'yxat). Qiymatlar matn ko'rinishida:
 * server son maydonini o'zi songa aylantiradi va tekshiradi. `idPrefix` bir sahifada ikki forma bo'lsa kerak.
 */
export function CustomFieldInputs({
  defs,
  values,
  onChange,
  idPrefix = 'cf',
}: {
  defs: FieldDef[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  idPrefix?: string;
}) {
  return (
    <>
      {defs.map((d) => {
        const id = `${idPrefix}-${d.key}`;
        const label = (
          <label htmlFor={id} className="block text-xs font-medium text-fg-2 mb-1">
            {d.label}
            {d.required && <span className="text-danger-ink"> *</span>}
            {!d.isActive && <span className="text-muted"> (faol emas)</span>}
          </label>
        );
        const value = values[d.key] ?? '';
        return (
          <div key={d.key}>
            {label}
            {d.type === 'SELECT' ? (
              <Select id={id} value={value} onChange={(e) => onChange(d.key, e.target.value)} required={d.required}>
                <option value="">— Tanlanmagan —</option>
                {/* Eski qiymat variantlar ro'yxatidan chiqib ketgan bo'lsa ham ko'rinadi */}
                {value && !d.options.includes(value) && <option value={value}>{value}</option>}
                {d.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id={id}
                type={d.type === 'NUMBER' ? 'number' : d.type === 'DATE' ? 'date' : 'text'}
                value={value}
                required={d.required}
                step={d.type === 'NUMBER' ? 'any' : undefined}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
