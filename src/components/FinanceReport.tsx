'use client';

import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { formatMoney } from '@/lib/money-input';
import type { Accrual, Bridge, CashFlow, CheckStatus, PriceIssue, ReconCheck } from '@/lib/finance-report';

interface ReportData {
  month: string;
  cashFlow: CashFlow;
  accrual: Accrual;
  bridge: Bridge;
  receivables: { debtTotal: number; debtors: number; prepaid: number };
  checks: ReconCheck[];
  status: CheckStatus;
  priceIssues: PriceIssue[];
  notes: string[];
}

interface LoadState {
  month: string;
  data: ReportData | null;
  error: string;
}

const STATUS_LABELS: Record<CheckStatus, string> = {
  OK: 'Hammasi joyida',
  WARN: "E'tibor kerak",
  FAIL: 'Xato topildi',
};

const money = (n: number) => `${formatMoney(n)} so'm`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;

function StatusIcon({ status }: { status: CheckStatus }) {
  if (status === 'OK') return <CircleCheck className="w-4 h-4 text-success-ink shrink-0 mt-0.5" aria-hidden />;
  if (status === 'WARN') return <CircleAlert className="w-4 h-4 text-warning-ink shrink-0 mt-0.5" aria-hidden />;
  return <CircleX className="w-4 h-4 text-danger-ink shrink-0 mt-0.5" aria-hidden />;
}

function Row({
  label,
  value,
  strong,
  muted,
  tone,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
  muted?: boolean;
  tone?: 'success' | 'danger';
}) {
  const color = tone === 'success' ? 'text-success-ink' : tone === 'danger' ? 'text-danger-ink' : 'text-fg';
  return (
    <div
      className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'border-t border-border pt-2.5 mt-1' : ''}`}
    >
      <span className={`text-sm ${muted ? 'text-muted' : 'text-fg-2'} ${strong ? 'font-semibold text-fg' : ''}`}>
        {label}
      </span>
      <span className={`text-sm tabular-nums whitespace-nowrap ${strong ? 'font-bold' : 'font-medium'} ${color}`}>
        {value}
      </span>
    </div>
  );
}

/**
 * Oylik moliyaviy hisobot: pul oqimi (kassa) va hisob-kitob (buxgalteriya) ALOHIDA ko'rsatiladi,
 * ular orasidagi farq ko'prik bilan tushuntiriladi. Pastda tekshiruvlar (reconciliation).
 */
export default function FinanceReport({
  month,
  methodLabels = {},
  categoryLabels = {},
}: {
  month: string;
  /** To'lov usuli kodi → nomi (bo'lmasa kodning o'zi ko'rsatiladi) */
  methodLabels?: Record<string, string>;
  /** Xarajat turi kodi → nomi */
  categoryLabels?: Record<string, string>;
}) {
  const [state, setState] = useState<LoadState>({ month: '', data: null, error: '' });

  useEffect(() => {
    let ignore = false;
    fetchJson<ReportData & { error?: string }>(`/api/finance/report?month=${month}`).then(({ ok, data }) => {
      if (ignore) return;
      setState(
        ok
          ? { month, data, error: '' }
          : { month, data: null, error: (data as { error?: string }).error || "Hisobotni yuklab bo'lmadi" },
      );
    });
    return () => {
      ignore = true;
    };
  }, [month]);

  if (state.month !== month) {
    return (
      <div className="p-6 space-y-3" aria-busy="true">
        <div className="h-24 rounded-xl skeleton-shimmer" />
        <div className="h-24 rounded-xl skeleton-shimmer" />
      </div>
    );
  }
  if (!state.data) {
    return (
      <div role="alert" className="m-5 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
        {state.error}
      </div>
    );
  }

  const { cashFlow: cf, accrual: ac, bridge, receivables, checks, priceIssues, notes } = state.data;

  return (
    <div className="p-5 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section aria-labelledby="rep-cash" className="rounded-2xl border border-border bg-surface-2 p-4">
          <h3 id="rep-cash" className="text-base font-bold text-fg">
            Pul oqimi (kassa)
          </h3>
          <p className="text-xs text-muted mb-2">Pul haqiqatan kirgan yoki chiqqan kun bo&apos;yicha</p>
          <Row label={`Qabul qilingan to'lovlar (${cf.paymentCount} ta)`} value={money(cf.cashIn)} tone="success" />
          {Object.entries(cf.cashInByMethod).map(([m, v]) => (
            <Row key={m} label={`• ${methodLabels[m] ?? m}`} value={money(v)} muted />
          ))}
          <Row label="Qaytarilgan pul" value={`− ${money(cf.refundsOut)}`} />
          <Row label="To'langan xarajatlar (oyliklar ham)" value={`− ${money(cf.expensesOut)}`} />
          {Object.entries(cf.expensesByCategory).map(([c, v]) => (
            <Row key={c} label={`• ${categoryLabels[c] ?? c}`} value={money(v)} muted />
          ))}
          <Row
            strong
            label="Sof pul oqimi"
            value={money(cf.net)}
            tone={cf.net >= 0 ? 'success' : 'danger'}
          />
          <p className="mt-2 text-xs text-muted">
            Berilgan chegirmalar: {money(cf.discountsGiven)} (pul emas, kassaga kirmaydi)
          </p>
        </section>

        <section aria-labelledby="rep-accrual" className="rounded-2xl border border-border bg-surface-2 p-4">
          <h3 id="rep-accrual" className="text-base font-bold text-fg">
            Hisob-kitob (foyda)
          </h3>
          <p className="text-xs text-muted mb-2">Xizmat davri bo&apos;yicha: pul qachon kelganidan qat&apos;i nazar</p>
          <Row label="Hisoblangan (oylik, dars, paket)" value={money(ac.charged)} />
          <Row label="Qaytarilgan (muzlatish, chiqish)" value={`− ${money(ac.chargeRefunds)}`} />
          <Row label="Berilgan chegirmalar" value={`− ${money(ac.discounts)}`} />
          {ac.otherIncome !== 0 && (
            <Row
              label="Boshqa kirimlar (ro'yxatdan o'tish, kitob, imtihon...)"
              value={signed(ac.otherIncome)}
            />
          )}
          <Row strong label="Sof daromad" value={money(ac.netRevenue)} />
          <Row label="Oyga tegishli xarajatlar (oylik — ish haqi oyi bo'yicha)" value={`− ${money(ac.expenses)}`} />
          {Object.entries(ac.expensesByCategory).map(([c, v]) => (
            <Row key={c} label={`• ${categoryLabels[c] ?? c}`} value={money(v)} muted />
          ))}
          <Row
            strong
            label="Hisob-kitob foydasi"
            value={money(ac.profit)}
            tone={ac.profit >= 0 ? 'success' : 'danger'}
          />
          <p className="mt-2 text-xs text-muted">
            Shu oy yozilgan eski qarzlar: {money(ac.openingDebtsRecorded)} (daromad emas, oldingi davrlardan)
          </p>
        </section>
      </div>

      <section aria-labelledby="rep-bridge" className="rounded-2xl border border-border p-4">
        <h3 id="rep-bridge" className="text-base font-bold text-fg">
          Nega ikkalasi farq qiladi?
        </h3>
        <p className="text-xs text-muted mb-2">Hisob-kitob foydasi − sof pul oqimi</p>
        <Row label="Hisob-kitob foydasi − sof pul oqimi" value={signed(bridge.difference)} strong />
        <Row
          label="Qarz o'zgarishi: daromad − yig'ilgan pul (musbat: kam yig'ilgan, manfiy: oldingi qarz yig'ilgan yoki oldindan to'langan)"
          value={signed(bridge.receivablesChange)}
        />
        <Row label="Xarajat vaqti farqi: oyga tegishli − shu oy to'langan" value={`− (${signed(bridge.expenseTiming)})`} />
        <p className="mt-2 text-xs text-muted">
          Hozirgi qarz: <b className="text-fg">{money(receivables.debtTotal)}</b> ({receivables.debtors} ta o&apos;quvchi) •
          oldindan to&apos;langan: <b className="text-fg">{money(receivables.prepaid)}</b>
        </p>
      </section>

      <section aria-labelledby="rep-checks" className="rounded-2xl border border-border p-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 id="rep-checks" className="text-base font-bold text-fg">
            Tekshiruvlar
          </h3>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <StatusIcon status={state.data.status} />
            {STATUS_LABELS[state.data.status]}
          </span>
        </div>
        <ul className="divide-y divide-border-subtle">
          {checks.map((c) => (
            <li key={c.id} className="py-2.5 flex items-start gap-2.5">
              <StatusIcon status={c.status} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">
                  {c.label}
                  {c.count > 0 && (
                    <span className="ml-2 text-xs font-semibold text-fg-2">
                      {c.count} ta{c.amount ? ` • ${money(c.amount)}` : ''}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
        {priceIssues.length > 0 && (
          <div className="mt-3 rounded-xl bg-warning-soft border border-warning-line p-3">
            <p className="text-sm font-semibold text-warning-ink mb-1">Shubhali narxlar</p>
            <ul className="space-y-1 text-xs text-warning-ink">
              {priceIssues.map((p) => (
                <li key={`${p.entityType}-${p.id}`}>
                  <b>{p.entityType === 'GROUP' ? 'Guruh' : 'Kurs'} «{p.name}»:</b> {p.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <ul className="space-y-1 text-xs text-muted list-disc pl-5">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
