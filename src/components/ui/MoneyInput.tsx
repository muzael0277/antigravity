'use client';

import { useLayoutEffect, useRef } from 'react';
import {
  MAX_MONEY_DIGITS,
  caretAfterDigits,
  digitsBeforeCaret,
  digitsOnly,
  formatMoneyDigits,
} from '@/lib/money-input';

type Props = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'inputMode'
> & {
  /** Faqat raqamlar: "260000" (ekranda "260 000" ko'rinadi) */
  value: string;
  onChange: (digits: string) => void;
};

/**
 * Pul kiritish maydoni: yozish paytida ming ajratgich ("260 000"), kursor joyi saqlanadi.
 * Saqlanadigan qiymat faqat raqamlar bo'lgani uchun `Number(value)` bilan ishlaydi.
 */
export default function MoneyInput({ value, onChange, onFocus, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const pendingDigits = useRef<number | null>(null);
  const shown = formatMoneyDigits(value);

  useLayoutEffect(() => {
    const el = ref.current;
    const n = pendingDigits.current;
    if (!el || n === null) return;
    pendingDigits.current = null;
    if (document.activeElement !== el) return;
    const pos = caretAfterDigits(shown, n);
    el.setSelectionRange(pos, pos);
  });

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    const typed = el.value;
    const count = digitsBeforeCaret(typed, el.selectionStart ?? typed.length);
    const current = digitsOnly(value);
    let next = digitsOnly(typed).slice(0, MAX_MONEY_DIGITS);
    let caretDigits = count;

    if (next === current) {
      // Raqamlar o'zgarmadi: bo'shliq o'chirilgan yoki raqam bo'lmagan belgi yozilgan
      const type = (e.nativeEvent as InputEvent).inputType;
      if (type === 'deleteContentBackward' && count > 0) {
        next = current.slice(0, count - 1) + current.slice(count);
        caretDigits = count - 1;
      } else if (type === 'deleteContentForward' && count < current.length) {
        next = current.slice(0, count) + current.slice(count + 1);
      } else {
        const pos = caretAfterDigits(shown, count);
        requestAnimationFrame(() => {
          if (ref.current && document.activeElement === ref.current) ref.current.setSelectionRange(pos, pos);
        });
        return;
      }
    }
    pendingDigits.current = caretDigits;
    onChange(next);
  }

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={shown}
      onChange={handleChange}
      onFocus={(e) => {
        onFocus?.(e);
        e.currentTarget.select();
      }}
    />
  );
}
