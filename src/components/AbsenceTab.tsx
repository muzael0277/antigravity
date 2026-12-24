'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { formatMoney } from '@/lib/money-input';

interface Absence {
  id: string;
  date: string;
  groupName: string;
  absentName: string;
  substituteName: string;
  excused: boolean;
  note: string | null;
  excusedAmount: number | null;
  lessonPay: number;
  substitutePay: number;
}
interface Data {
  absences: Absence[];
  canMark: boolean;
  canPrice: boolean;
}

/** O'qituvchilar tabeli: "-" sababsiz (haq hisoblanmaydi), "S" sababli (summani buxgalter yozadi) */
export default function AbsenceTab({ month, onChanged }: { month: string; onChanged: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    fetchJson<Data>(`/api/finance/salaries/absences?month=${month}`).then((r) => {
      if (r.ok) setData(r.data);
      else setError("Tabelni yuklab bo'lmadi");
    });
  }, [month]);
  useEffect(load, [load]);

  async function patch(id: string, body: Record<string, unknown>) {
    setError('');
    const r = await sendJson(`/api/finance/salaries/absences/${id}`, 'PATCH', body);
    if (!r.ok) setError(r.error || "Saqlab bo'lmadi");
    load();
    onChanged();
  }

  if (!data) return <p className="text-sm text-muted">{error || 'Yuklanmoqda…'}</p>;
  if (!data.absences.length) {
    return <EmptyState title="Bu oyda o'rinbosarlik yo'q" description="Guruh jadvalida darsga o'rinbosar qo'yilganda yozuv shu yerda paydo bo'ladi." />;
  }
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      {data.absences.map((a) => (
        <div key={a.id} className="bg-surface border border-border rounded-2xl p-4 grid gap-3 md:grid-cols-[1fr_9rem_1fr_10rem] md:items-center" data-testid="absence">
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-fg">{a.absentName}</p>
            <p className="text-xs text-muted">
              {a.date} · {a.groupName} · o&apos;rniga {a.substituteName}
            </p>
            <p className="text-xs text-muted">
              1 dars haqi {formatMoney(a.lessonPay)} · o&apos;rinbosarga {formatMoney(a.substitutePay)}
            </p>
          </div>
          <select className={inputClass} aria-label="Tabel holati" value={a.excused ? 'S' : '-'} disabled={!data.canMark} onChange={(e) => patch(a.id, { excused: e.target.value === 'S' })}>
            <option value="-">- sababsiz</option>
            <option value="S">S sababli</option>
          </select>
          <input
            key={`n-${a.note}`}
            className={`${inputClass} min-w-0`}
            aria-label="Izoh"
            placeholder="Izoh"
            defaultValue={a.note ?? ''}
            disabled={!data.canMark}
            maxLength={500}
            onBlur={(e) => e.target.value !== (a.note ?? '') && patch(a.id, { note: e.target.value })}
          />
          {a.excused ? (
            <input
              key={`a-${a.excusedAmount}`}
              className={`${inputClass} min-w-0`}
              aria-label="Sababli kun summasi"
              placeholder="Summa (so'm)"
              inputMode="numeric"
              defaultValue={a.excusedAmount ?? ''}
              disabled={!data.canPrice}
              onBlur={(e) => e.target.value !== String(a.excusedAmount ?? '') && patch(a.id, { amount: e.target.value.replace(/\s/g, '') })}
            />
          ) : (
            <p className="text-xs text-muted">Haq hisoblanmaydi</p>
          )}
        </div>
      ))}
    </div>
  );
}
