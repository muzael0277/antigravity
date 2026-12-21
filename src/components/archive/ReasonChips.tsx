'use client';

import { useEffect, useState } from 'react';
import { fetchJson } from '@/lib/fetch-json';

/** Sabablar katalogidan tezkor tanlov (bosilsa matn maydoniga yoziladi). Katalog bo'sh/yuklanmasa hech narsa ko'rsatilmaydi */
export default function ReasonChips({ kind, value, onPick }: { kind: 'DEPARTURE' | 'GROUP_REMOVAL'; value: string; onPick: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    fetchJson<{ reasons?: { name: string }[] }>(`/api/archive/reasons?kind=${kind}`).then((r) => {
      if (alive && r.ok) setNames((r.data.reasons ?? []).map((x) => x.name));
    });
    return () => { alive = false; };
  }, [kind]);
  if (names.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" data-testid="reason-chips">
      {names.map((n) => (
        <button key={n} type="button" onClick={() => onPick(n)} aria-pressed={value === n}
          className={`rounded-full border px-2.5 py-0.5 text-xs ${value === n ? 'border-brand bg-brand-soft text-brand-ink' : 'border-border text-fg-2 hover:bg-surface-2'}`}>
          {n}
        </button>
      ))}
    </div>
  );
}
