'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Button from '@/components/ui/Button';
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

/** Asosiy o'qituvchidan ayriladigan summa: dars haqi minus sababli kun uchun yozilgani */
const deduction = (a: Absence) => a.lessonPay - (a.excused ? (a.excusedAmount ?? 0) : 0);
const mark = (a: Absence) => (a.excused ? 'S (sababli)' : 'sababsiz (-)');

/** Oy yakuni: har bir o'qituvchi bo'yicha jami ayirma va o'rinbosarlik haqi */
function perTeacher(list: Absence[]) {
  const map = new Map<string, { name: string; missed: number; deducted: number; covered: number; earned: number }>();
  const row = (name: string) => {
    let r = map.get(name);
    if (!r) map.set(name, (r = { name, missed: 0, deducted: 0, covered: 0, earned: 0 }));
    return r;
  };
  for (const a of list) {
    const main = row(a.absentName);
    main.missed++;
    main.deducted += deduction(a);
    const sub = row(a.substituteName);
    sub.covered++;
    sub.earned += a.substitutePay;
  }
  return [...map.values()].sort((x, y) => x.name.localeCompare(y.name));
}

function downloadCsv(list: Absence[], month: string) {
  const head = ['Sana', 'Guruh', 'Kelmagan ustoz', "O'rinbosar", 'Tabel', 'Izoh', 'Dars haqi', 'Asosiy ustozdan ayrildi', "O'rinbosarga"];
  // "=", "+", "-", "@" bilan boshlangan matn Excel'da formula bo'lib ketmasin
  const cell = (v: string | number) => {
    const t = typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : String(v);
    return `"${t.replaceAll('"', '""')}"`;
  };
  const rows = list.map((a) => [a.date, a.groupName, a.absentName, a.substituteName, mark(a), a.note ?? '', a.lessonPay, deduction(a), a.substitutePay]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `orinbosarlar-${month}.csv`;
  link.click();
  URL.revokeObjectURL(url);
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
      <div className="bg-surface border border-border rounded-2xl p-4 space-y-2" data-testid="absence-summary">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">Oy yakuni: {data.absences.length} ta o&apos;rinbosarlik</h3>
          <Button size="sm" variant="secondary" onClick={() => downloadCsv(data.absences, month)}>
            Excel uchun yuklab olish
          </Button>
        </div>
        <ul className="divide-y divide-border-subtle text-sm">
          {perTeacher(data.absences).map((t) => (
            <li key={t.name} className="py-1.5 flex flex-wrap justify-between gap-x-4">
              <span className="font-medium text-fg">{t.name}</span>
              <span className="text-fg-2">
                {t.missed > 0 && `kelmadi ${t.missed}: −${formatMoney(t.deducted)}`}
                {t.missed > 0 && t.covered > 0 && ' · '}
                {t.covered > 0 && `o'rniga kirdi ${t.covered}: +${formatMoney(t.earned)}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {data.absences.map((a) => (
        <div key={a.id} className="bg-surface border border-border rounded-2xl p-4 grid gap-3 md:grid-cols-[1fr_9rem_1fr_10rem] md:items-center" data-testid="absence">
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-fg">{a.absentName}</p>
            <p className="text-xs text-muted">
              {a.date} · {a.groupName} · o&apos;rniga {a.substituteName}
            </p>
            <p className="text-xs text-muted">
              1 dars haqi {formatMoney(a.lessonPay)} · ayrildi {formatMoney(deduction(a))} · o&apos;rinbosarga {formatMoney(a.substitutePay)}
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
