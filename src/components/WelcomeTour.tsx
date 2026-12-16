'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button, { buttonClass } from '@/components/ui/Button';
import { OPEN_TOUR_EVENT, tourStorageKey, type TourStep } from '@/lib/help-content';

function markSeen(userId: string) {
  try {
    window.localStorage.setItem(tourStorageKey(userId), '1');
  } catch {
    // Brauzer xotirasi yopiq bo'lsa: keyingi kirishda yana chiqadi, xato emas
  }
}

function wasSeen(userId: string): boolean {
  try {
    return window.localStorage.getItem(tourStorageKey(userId)) === '1';
  } catch {
    return true;
  }
}

/**
 * Birinchi kirish yo'l-yo'rig'i (rolga qarab). Bir marta ko'rsatiladi (shu brauzerda),
 * yopilsa qayta chiqmaydi. Yordam sahifasidagi tugma `OPEN_TOUR_EVENT` bilan qayta ochadi.
 */
export default function WelcomeTour({ userId, steps }: { userId: string; steps: TourStep[] }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    // Sahifa chizilib bo'lgach ochiladi (birinchi chizishga xalaqit bermaydi)
    const t = window.setTimeout(() => {
      if (steps.length > 0 && !wasSeen(userId)) setOpen(true);
    }, 700);
    const reopen = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_TOUR_EVENT, reopen);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(OPEN_TOUR_EVENT, reopen);
    };
  }, [userId, steps.length]);

  if (steps.length === 0) return null;

  const step = steps[Math.min(index, steps.length - 1)];
  const last = index >= steps.length - 1;

  function close() {
    markSeen(userId);
    setOpen(false);
    setIndex(0);
  }

  return (
    <Modal open={open} title={step.title} onClose={close}>
      <div className="space-y-5">
        <p className="text-sm text-fg-2 leading-relaxed">{step.body}</p>

        {step.link && (
          <Link href={step.link.href} onClick={close} className={buttonClass('soft', 'sm')}>
            {step.link.label}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
        )}

        <div className="flex items-center justify-center gap-1.5" aria-label={`${index + 1}-qadam, jami ${steps.length}`}>
          {steps.map((_, i) => (
            <span
              key={i}
              aria-hidden
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-primary' : 'w-1.5 bg-surface-3'}`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            {last ? 'Yopish' : "O'tkazib yuborish"}
          </Button>
          <div className="flex items-center gap-2">
            {index > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setIndex((i) => i - 1)}>
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
                Orqaga
              </Button>
            )}
            {last ? (
              <Button size="sm" onClick={close} data-autofocus>
                <Check className="w-3.5 h-3.5" aria-hidden />
                Tushunarli
              </Button>
            ) : (
              <Button size="sm" onClick={() => setIndex((i) => i + 1)} data-autofocus>
                Keyingi
                <ArrowRight className="w-3.5 h-3.5" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
