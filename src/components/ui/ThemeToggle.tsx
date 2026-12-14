'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { THEME_STORAGE_KEY, resolveTheme, type ThemePreference } from './theme';
import { cn } from './cn';

const CHANGE_EVENT = 'lxcrm-theme-change';

function readPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function subscribe(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(CHANGE_EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(CHANGE_EVENT, cb);
  };
}

function apply(pref: ThemePreference) {
  document.documentElement.setAttribute('data-theme', resolveTheme(pref));
}

const ORDER: ThemePreference[] = ['light', 'dark', 'system'];
const LABEL: Record<ThemePreference, string> = {
  light: "Yorug' mavzu",
  dark: "Qorong'i mavzu",
  system: 'Tizim mavzusi',
};

/** Yorug' → qorong'i → tizim mavzusi almashtirgichi (localStorage da saqlanadi) */
export default function ThemeToggle({ className }: { className?: string }) {
  // Serverda 'system' chiziladi, mijozda saqlangan tanlov o'qiladi (gidratsiya xatosiz).
  const pref = useSyncExternalStore(subscribe, readPreference, () => 'system' as ThemePreference);

  // <head> skripti qo'ygan atributni qayta qo'llash (dev rejimidagi qayta o'rnatishdan keyin)
  // va "tizim" tanlanganda OS sozlamasi o'zgarishini kuzatish.
  useLayoutEffect(() => {
    apply(pref);
    if (pref !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [pref]);

  function cycle() {
    const next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length];
    try {
      if (next === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* localStorage yopiq bo'lishi mumkin */
    }
    apply(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  const Icon = pref === 'dark' ? Moon : pref === 'light' ? Sun : Monitor;
  const nextLabel = LABEL[ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]];

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`${LABEL[pref]}. Almashtirish: ${nextLabel.toLowerCase()}`}
      title={`${LABEL[pref]} (bosing: ${nextLabel.toLowerCase()})`}
      className={cn(
        'p-2 rounded-xl text-fg-2 hover:bg-surface-3 hover:text-fg transition cursor-pointer',
        className
      )}
    >
      <Icon className="w-5 h-5" aria-hidden />
    </button>
  );
}
