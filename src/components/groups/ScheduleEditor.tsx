'use client';

import { Copy } from 'lucide-react';
import { Input } from '@/components/ui/Field';
import Button from '@/components/ui/Button';
import { WEEKDAYS, WEEKDAY_NAMES, type WeeklySchedule } from '@/lib/group-schedule';

const PRESETS: { label: string; days: number[] }[] = [
  { label: 'Du-Chor-Ju', days: [1, 3, 5] },
  { label: 'Se-Pay-Sha', days: [2, 4, 6] },
  { label: 'Du–Sha', days: [1, 2, 3, 4, 5, 6] },
  { label: 'Sha-Ya', days: [6, 7] },
];

/**
 * Haftalik jadval tahrirlovchi: istalgan kunlar (yakshanba ham) va har bir kun uchun alohida boshlanish/tugash vaqti.
 * Faqat qiymatni boshqaradi; tekshiruv va saqlash serverda.
 */
export default function ScheduleEditor({
  value,
  onChange,
  idPrefix = 'sched',
}: {
  value: WeeklySchedule;
  onChange: (next: WeeklySchedule) => void;
  idPrefix?: string;
}) {
  const firstDay = WEEKDAYS.find((d) => value[d]);
  const defaultSlot = firstDay ? value[firstDay] : { start: '14:00', end: '16:00' };

  function toggle(day: number) {
    const next = { ...value };
    if (next[day]) delete next[day];
    else next[day] = { ...defaultSlot };
    onChange(next);
  }
  function setTime(day: number, key: 'start' | 'end', time: string) {
    onChange({ ...value, [day]: { ...value[day], [key]: time } });
  }
  function applyPreset(days: number[]) {
    const next: WeeklySchedule = {};
    for (const d of days) next[d] = { ...defaultSlot };
    onChange(next);
  }
  function copyToAll() {
    if (!firstDay) return;
    const slot = value[firstDay];
    const next: WeeklySchedule = {};
    for (const d of WEEKDAYS) if (value[d]) next[d] = { ...slot };
    onChange(next);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted mr-1">Tezkor tanlov:</span>
        {PRESETS.map((p) => (
          <Button key={p.label} size="sm" variant="secondary" onClick={() => applyPreset(p.days)}>
            {p.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" icon={<Copy className="w-3.5 h-3.5" />} onClick={copyToAll} disabled={!firstDay}>
          Birinchi kun vaqtini hammasiga
        </Button>
      </div>
      <ul className="divide-y divide-border-subtle rounded-xl border border-border bg-surface">
        {WEEKDAYS.map((d) => {
          const on = !!value[d];
          return (
            <li key={d} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <label className="flex items-center gap-2 w-36 text-sm font-medium text-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(d)}
                  className="w-4 h-4 accent-primary"
                  aria-label={`${WEEKDAY_NAMES[d]} — dars bor`}
                />
                {WEEKDAY_NAMES[d]}
              </label>
              {on ? (
                <div className="flex items-center gap-2">
                  <Input
                    id={`${idPrefix}-${d}-start`}
                    type="time"
                    value={value[d].start}
                    onChange={(e) => setTime(d, 'start', e.target.value)}
                    aria-label={`${WEEKDAY_NAMES[d]} boshlanish vaqti`}
                    className="!w-32 !py-1.5"
                  />
                  <span className="text-muted">–</span>
                  <Input
                    id={`${idPrefix}-${d}-end`}
                    type="time"
                    value={value[d].end}
                    onChange={(e) => setTime(d, 'end', e.target.value)}
                    aria-label={`${WEEKDAY_NAMES[d]} tugash vaqti`}
                    className="!w-32 !py-1.5"
                  />
                </div>
              ) : (
                <span className="text-xs text-muted">Dars yo&apos;q</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
