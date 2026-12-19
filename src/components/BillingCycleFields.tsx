'use client';

import { BILLING_CYCLES, CYCLE_LABELS, describeCycle, isBillingCycle, resolveCycle } from '@/lib/billing-cycles';
import type { FormField } from '@/components/ui/FormModal';

/**
 * Kurs va guruh formalari uchun hisoblash davri maydonlari (5-bosqich).
 * Bo'sh qiymat = meros: kursda "kalendar oy", guruhda "kursdagidek".
 * Narx — bitta hisoblash davri uchun (masalan, chorak tanlansa, narx 3 oy uchun).
 */

export interface CycleValues {
  billingCycle: string;
  cycleLength: string;
  billingDay: string;
}

export const EMPTY_CYCLE: CycleValues = { billingCycle: '', cycleLength: '', billingDay: '' };

interface CycleRow {
  billingCycle?: string | null;
  cycleLength?: number | null;
  billingDay?: number | null;
}

export function cycleValuesOf(row: CycleRow | null | undefined): CycleValues {
  return {
    billingCycle: row?.billingCycle ?? '',
    cycleLength: row?.cycleLength != null ? String(row.cycleLength) : '',
    billingDay: row?.billingDay != null ? String(row.billingDay) : '',
  };
}

export const needsLength = (cycle: string) => cycle === 'MULTI_MONTH' || cycle === 'CUSTOM_DAYS';
export const needsDay = (cycle: string) => cycle === 'MULTI_MONTH' || cycle === 'QUARTER' || cycle === 'YEAR';

export function cycleOptions(inheritLabel: string) {
  return [{ value: '', label: inheritLabel }, ...BILLING_CYCLES.map((c) => ({ value: c, label: CYCLE_LABELS[c] }))];
}

/** `FormModal` uchun maydonlar */
export function cycleFormFields(inheritLabel: string): FormField[] {
  return [
    {
      name: 'billingCycle',
      label: 'Hisoblash davri',
      type: 'select',
      options: cycleOptions(inheritLabel),
      hint: "Narx — bitta hisoblash davri uchun. Davr o'zgarsa, allaqachon yozilgan hisoblar o'zgarmaydi.",
      full: true,
    },
    {
      name: 'cycleLength',
      label: 'Davr uzunligi (oy yoki kun)',
      type: 'number',
      min: 1,
      showIf: (v) => needsLength(v.billingCycle),
    },
    {
      name: 'billingDay',
      label: 'Hisoblash kuni (1–28) — ixtiyoriy',
      type: 'number',
      min: 1,
      placeholder: "Bo'sh — qo'shilgan kundan",
      showIf: (v) => needsDay(v.billingCycle),
    },
  ];
}

/** Qisqa tavsif kartochka uchun. Kalendar oy (standart) bo'lsa null. */
export function cycleSummary(course: CycleRow | null | undefined, group: CycleRow | null | undefined): string | null {
  const own = group && isBillingCycle(group.billingCycle) ? group : course;
  if (!own || !isBillingCycle(own.billingCycle) || own.billingCycle === 'MONTH') return null;
  return describeCycle(
    resolveCycle(
      {
        billingCycle: course?.billingCycle ?? null,
        cycleLength: course?.cycleLength ?? null,
        billingDay: course?.billingDay ?? null,
      },
      {
        billingCycle: group?.billingCycle ?? null,
        cycleLength: group?.cycleLength ?? null,
        billingDay: group?.billingDay ?? null,
      }
    )
  );
}

const fieldCls =
  'w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';

/** Yangi kurs / guruh (inline forma) uchun maydonlar bloki */
export function CycleInputs({
  value,
  onChange,
  inheritLabel,
  idPrefix,
}: {
  value: CycleValues;
  onChange: (next: CycleValues) => void;
  inheritLabel: string;
  idPrefix: string;
}) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-cycle`} className="block text-xs font-medium text-fg-2 mb-1">
          Hisoblash davri
        </label>
        <select
          id={`${idPrefix}-cycle`}
          value={value.billingCycle}
          onChange={(e) => onChange({ billingCycle: e.target.value, cycleLength: '', billingDay: '' })}
          className={fieldCls}
        >
          {cycleOptions(inheritLabel).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">Narx — bitta hisoblash davri uchun.</p>
      </div>
      {needsLength(value.billingCycle) && (
        <div>
          <label htmlFor={`${idPrefix}-len`} className="block text-xs font-medium text-fg-2 mb-1">
            {value.billingCycle === 'MULTI_MONTH' ? 'Necha oyda bir marta (1–24)' : 'Necha kunda bir marta (1–366)'}
          </label>
          <input
            id={`${idPrefix}-len`}
            type="number"
            min={1}
            required
            value={value.cycleLength}
            onChange={(e) => onChange({ ...value, cycleLength: e.target.value })}
            className={fieldCls}
          />
        </div>
      )}
      {needsDay(value.billingCycle) && (
        <div>
          <label htmlFor={`${idPrefix}-day`} className="block text-xs font-medium text-fg-2 mb-1">
            Hisoblash kuni (1–28) — ixtiyoriy
          </label>
          <input
            id={`${idPrefix}-day`}
            type="number"
            min={1}
            max={28}
            value={value.billingDay}
            onChange={(e) => onChange({ ...value, billingDay: e.target.value })}
            placeholder="Bo'sh — qo'shilgan kundan"
            className={fieldCls}
          />
        </div>
      )}
    </>
  );
}
