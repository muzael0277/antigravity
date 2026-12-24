'use client';

import { useState } from 'react';
import Modal from './Modal';
import Button from './Button';
import MoneyInput from './MoneyInput';
import { inputClass } from './Field';

export interface FormField {
  name: string;
  label: string;
  /** `money`: yozish paytida ming ajratgich ("260 000"); qiymat faqat raqamlar ("260000") */
  type?:
    | 'text'
    | 'tel'
    | 'email'
    | 'number'
    | 'money'
    | 'password'
    | 'select'
    | 'textarea'
    | 'time'
    | 'month'
    | 'date'
    | 'datetime-local';
  required?: boolean;
  placeholder?: string;
  options?: { value: string; label: string }[];
  /** Boshqa maydon qiymatiga bog'liq variantlar; tanlangan qiymat ro'yxatda qolmasa bo'shatiladi */
  optionsFor?: (values: FormValues) => { value: string; label: string }[];
  /** Butun qatorni egallash */
  full?: boolean;
  hint?: string;
  /** Qiymatga qarab o'zgaradigan izoh (masalan, kursdan meros narx) */
  help?: (values: FormValues) => string | null | undefined;
  /** Qiymatga qarab o'zgaradigan ogohlantirish (sariq), saqlashni to'smaydi */
  warn?: (values: FormValues) => string | null | undefined;
  min?: number;
  /** Faqat shart bajarilganda ko'rsatiladi */
  showIf?: (values: FormValues) => boolean;
  /** Shart bajarilsa maydon pul maydoni bo'ladi (masalan, qiymat so'mda bo'lsa; foizda oddiy son) */
  moneyIf?: (values: FormValues) => boolean;
}

export type FormValues = Record<string, string>;

/**
 * Tahrirlash uchun umumiy modal forma. `onSubmit` xato matnini qaytarsa,
 * forma ochiq qoladi va xatoni ko'rsatadi.
 */
export default function FormModal({
  open,
  title,
  fields,
  initial,
  submitLabel = 'Saqlash',
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  fields: FormField[];
  initial: FormValues;
  submitLabel?: string;
  onClose: () => void;
  onSubmit: (values: FormValues) => Promise<string | void>;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      {open && (
        <FormBody
          fields={fields}
          initial={initial}
          submitLabel={submitLabel}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  );
}

const inputCls = inputClass;

function FormBody({
  fields,
  initial,
  submitLabel,
  onClose,
  onSubmit,
}: {
  fields: FormField[];
  initial: FormValues;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (values: FormValues) => Promise<string | void>;
}) {
  const [raw, setValues] = useState<FormValues>(initial);
  const values = { ...raw };
  for (const f of fields) {
    if (f.optionsFor && values[f.name] && !f.optionsFor(raw).some((o) => o.value === values[f.name])) values[f.name] = '';
  }
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handle(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const err = await onSubmit(values);
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={handle} className="space-y-4">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {fields.map((f) => {
          if (f.showIf && !f.showIf(values)) return null;
          const id = `fm-${f.name}`;
          const helpText = f.help?.(values) || null;
          const warnText = f.warn?.(values) || null;
          const describedBy =
            [f.hint ? `${id}-hint` : '', helpText ? `${id}-help` : '', warnText ? `${id}-warn` : '']
              .filter(Boolean)
              .join(' ') || undefined;
          const common = {
            id,
            name: f.name,
            required: f.required,
            value: values[f.name] ?? '',
            placeholder: f.placeholder,
            'aria-describedby': describedBy,
          };
          const set = (v: string) => setValues((prev) => ({ ...prev, [f.name]: v }));
          return (
            <div key={f.name} className={f.full || f.type === 'textarea' ? 'sm:col-span-2' : ''}>
              <label htmlFor={id} className="block text-xs font-medium text-fg-2 mb-1">
                {f.label}
                {f.required && <span className="text-danger-ink"> *</span>}
              </label>
              {f.type === 'select' ? (
                <select {...common} onChange={(e) => set(e.target.value)} className={inputCls}>
                  {(f.optionsFor?.(values) ?? f.options)?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea
                  {...common}
                  rows={3}
                  onChange={(e) => set(e.target.value)}
                  className={`${inputCls} resize-y`}
                />
              ) : f.type === 'money' || f.moneyIf?.(values) ? (
                <MoneyInput {...common} onChange={set} className={inputCls} />
              ) : (
                <input
                  {...common}
                  type={f.type || 'text'}
                  min={f.min}
                  onFocus={f.type === 'number' ? (e) => e.currentTarget.select() : undefined}
                  autoComplete={f.type === 'password' ? 'new-password' : undefined}
                  onChange={(e) => set(e.target.value)}
                  className={inputCls}
                />
              )}
              {f.hint && <p id={`${id}-hint`} className="mt-1 text-xs text-muted">{f.hint}</p>}
              {helpText && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{helpText}</p>}
              {warnText && (
                <p id={`${id}-warn`} role="status" className="mt-1 text-xs font-medium text-warning-ink">
                  {warnText}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3 pt-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" loading={saving} className="px-5">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
