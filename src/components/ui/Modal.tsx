'use client';

import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/** Serverda false, brauzerda true: portal faqat brauzerda chiziladi (gidratatsiya xatosiz) */
const subscribeNoop = () => () => {};
const useIsClient = () =>
  useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Ochiq oynalar tartibi (eng ustkisi oxirida). Ichma-ich oynada (masalan, forma ustida tasdiqlash)
 * Esc va Tab faqat eng ustki oynaga ta'sir qiladi: pastdagisi yopilib ketmaydi va fokusni tortib olmaydi.
 */
const openModals: symbol[] = [];

/**
 * Kirish imkoniyati (a11y) hisobga olingan modal oyna:
 * Esc yopadi, Tab fokus oyna ichida aylanadi, yopilgach fokus oldingi joyiga qaytadi.
 */
export default function Modal({
  open,
  title,
  onClose,
  children,
  size = 'md',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const titleId = useId();
  const isClient = useIsClient();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const me = Symbol('modal');
    openModals.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (items.length === 0) {
        e.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Birinchi kiritish maydoniga fokus
    const t = setTimeout(() => {
      const el = panelRef.current?.querySelector<HTMLElement>(
        'input:not([type=hidden]), select, textarea, button[data-autofocus]'
      );
      (el ?? panelRef.current)?.focus();
    }, 30);
    return () => {
      clearTimeout(t);
      const at = openModals.indexOf(me);
      if (at >= 0) openModals.splice(at, 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open || !isClient) return null;

  const width = size === 'sm' ? 'max-w-sm' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';

  // Portal: sahifa o'rami `animate-fade-in-up` (transform) bo'lsa, `fixed` oyna shu o'ramga bog'lanib,
  // ko'rinish oynasidan tashqarida qolardi. `document.body` ga chizish buni bartaraf etadi.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-overlay backdrop-blur-[2px] animate-fade-in"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative w-full ${width} bg-surface rounded-t-2xl sm:rounded-2xl shadow-pop border border-border max-h-[92vh] overflow-y-auto animate-fade-in-up outline-none`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-border-subtle bg-surface/95 backdrop-blur">
          <h2 id={titleId} className="text-base font-bold text-fg">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="p-1.5 rounded-lg text-muted hover:text-fg hover:bg-surface-3 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body
  );
}
