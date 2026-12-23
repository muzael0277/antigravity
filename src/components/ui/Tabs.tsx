'use client';

import { useRef } from 'react';
import { cn } from './cn';

export interface TabItem<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number;
}

/**
 * Yorliqlar (segment ko'rinishida). Klaviatura: ←/→, Home/End.
 * Panel uchun `controlsPanels`, `id={tabPanelId(idPrefix, value)}` va `aria-labelledby={tabId(idPrefix, value)}` bering.
 */
export default function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix = 'tab',
  controlsPanels = false,
  className,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  idPrefix?: string;
  /** true bo'lsa aria-controls qo'yiladi (panelga tabPanelId berilganda) */
  controlsPanels?: boolean;
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('flex gap-1 p-1 bg-surface-3 rounded-xl relative overflow-x-auto max-w-full w-fit', className)}
    >
      {items.map((it, i) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={tabId(idPrefix, it.value)}
            role="tab"
            type="button"
            aria-selected={active}
            aria-controls={controlsPanels ? tabPanelId(idPrefix, it.value) : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(it.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition cursor-pointer',
              active ? 'bg-surface text-fg shadow-card' : 'text-fg-2 hover:text-fg'
            )}
          >
            {it.icon}
            {it.label}
            {typeof it.count === 'number' && (
              <span
                className={cn(
                  'text-[11px] font-semibold px-1.5 py-0.5 rounded-full',
                  active ? 'bg-primary-soft text-primary-ink' : 'bg-surface-4 text-fg-2'
                )}
              >
                {it.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function tabId(prefix: string, value: string) {
  return `${prefix}-tab-${value}`;
}

export function tabPanelId(prefix: string, value: string) {
  return `${prefix}-panel-${value}`;
}
