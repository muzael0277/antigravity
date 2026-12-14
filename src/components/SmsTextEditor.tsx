'use client';

import { useRef } from 'react';
import {
  TEMPLATE_VARS,
  TEMPLATE_VAR_LABELS,
  renderTemplate,
  smsInfo,
  smsSafeText,
  type TemplateVars,
} from '@/lib/sms-core';

/** Namuna qiymatlar: belgilar sonini taxminan hisoblash uchun */
export const SAMPLE_VARS: TemplateVars = {
  student: 'Aliyev Vali',
  group: 'Ingliz tili A1',
  date: '14.12.2026',
  balance: -350000,
  debt: 350000,
  amount: 400000,
  school: 'LX Academy',
};

/** SMS matni muharriri: o'zgaruvchilar tugmalari, belgilar va SMS qismlari soni */
export default function SmsTextEditor({
  value,
  onChange,
  label,
  vars = SAMPLE_VARS,
  disabled = false,
  rows = 4,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  vars?: TemplateVars;
  disabled?: boolean;
  rows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const rendered = smsSafeText(renderTemplate(value, vars));
  const info = smsInfo(rendered);

  function insert(name: string) {
    const el = ref.current;
    const token = `{${name}}`;
    if (!el) {
      onChange(value + token);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <div className="space-y-2">
      {label && <label className="block text-xs font-semibold text-slate-600">{label}</label>}
      <textarea
        ref={ref}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        maxLength={1000}
        aria-label={label || 'Xabar matni'}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white disabled:bg-slate-50 disabled:text-slate-500"
      />
      {!disabled && (
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => insert(v)}
              title={TEMPLATE_VAR_LABELS[v]}
              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-xs font-mono text-slate-600 cursor-pointer"
            >
              {`{${v}}`}
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500">
        {info.chars} belgi · <b className={info.parts > 1 ? 'text-amber-700' : 'text-slate-700'}>{info.parts} SMS</b> ·{' '}
        {info.encoding === 'GSM7' ? 'Lotin (160 / 153)' : 'Kirill / Unicode (70 / 67)'} · qolgan {info.remaining}
        <span className="block text-slate-400">
          O&apos;zgaruvchilar namuna qiymat bilan hisoblangan; haqiqiy uzunlik qabul qiluvchiga qarab farq qiladi.
          SMS&apos;da ʻ ʼ belgilari oddiy &apos; ga almashtiriladi.
        </span>
      </p>
    </div>
  );
}
