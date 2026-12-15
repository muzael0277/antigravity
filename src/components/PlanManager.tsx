'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Crown, Loader2, Receipt } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { Badge, type Tone } from '@/components/ui/Badge';

type LimitKey = 'students' | 'staff' | 'branches' | 'groups';
interface PlanDef {
  key: 'FREE' | 'STANDARD' | 'PREMIUM';
  name: string;
  price: number;
  description: string;
  limits: Record<LimitKey, number | null>;
  features: string[];
}
interface Invoice {
  id: string;
  plan: string;
  months: number;
  amount: number;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  createdAt: string;
  paidAt: string | null;
}
interface PlanData {
  enabled: boolean;
  current: { key: PlanDef['key']; name: string; source: 'LEGACY' | 'TRIAL' | 'PAID' | 'FREE'; until: string | null };
  usage: Record<LimitKey, number>;
  limits: Record<LimitKey, number | null>;
  plans: PlanDef[];
  features: Record<string, string>;
  limitLabels: Record<LimitKey, string>;
  months: number[];
  invoices: Invoice[];
  support: string | null;
}

const money = (n: number) => `${n.toLocaleString('ru-RU')} so'm`;
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('ru-RU') : '—');
const SOURCE_TEXT: Record<PlanData['current']['source'], string> = {
  LEGACY: "Barcha imkoniyatlar ochiq (tariflardan oldin ochilgan markaz)",
  TRIAL: 'Sinov muddati',
  PAID: "To'langan",
  FREE: 'Bepul',
};
const STATUS: Record<Invoice['status'], { text: string; tone: Tone }> = {
  PENDING: { text: "To'lov kutilmoqda", tone: 'warning' },
  PAID: { text: 'Tasdiqlangan', tone: 'success' },
  CANCELLED: { text: 'Bekor qilingan', tone: 'neutral' },
};
const DISCOUNT: Record<number, string> = { 6: '−5%', 12: '−10%' };

export default function PlanManager() {
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState('');
  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    fetchJson<PlanData & { error?: string }>('/api/settings/plan').then(({ ok, data }) => {
      if (ok) setData(data);
      else setError(data.error || "Ma'lumotni olib bo'lmadi");
    });
  }, []);
  useEffect(load, [load]);

  async function request(plan: PlanDef['key']) {
    setBusy(plan);
    setNotice('');
    const r = await sendJson('/api/settings/plan', 'POST', { plan, months });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setError('');
    setNotice("So'rov yuborildi. To'lov qilganingizdan keyin tarif yoqiladi.");
    load();
  }

  if (!data) {
    return error ? (
      <p role="alert" className="text-danger-ink text-sm">{error}</p>
    ) : (
      <div className="flex items-center gap-2 text-muted text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
      </div>
    );
  }

  const { current } = data;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tarif"
        description="Markazingiz tarifi, cheklovlar va tarifni oshirish."
        icon={<Crown className="w-5 h-5" />}
      />

      {error && <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</p>}
      {notice && <p role="status" className="p-3 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm">{notice}</p>}

      {!data.enabled && (
        <p className="p-3 rounded-xl bg-info-soft border border-info-line text-info-ink text-sm">
          Tariflar hali ishga tushirilmagan: hozir barcha imkoniyatlar cheklovsiz ochiq. Quyida rejalashtirilgan tariflar.
        </p>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold text-fg">{current.name}</h2>
          <Badge tone={current.source === 'FREE' ? 'neutral' : 'primary'}>{SOURCE_TEXT[current.source]}</Badge>
          {current.until && <span className="text-sm text-muted">{date(current.until)} gacha</span>}
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(Object.keys(data.limitLabels) as LimitKey[]).map((k) => {
            const max = data.limits[k];
            const used = data.usage[k];
            const over = max !== null && used >= max;
            return (
              <div key={k} className="p-3 rounded-xl bg-surface-2 border border-border-subtle">
                <p className="text-xs text-muted">{data.limitLabels[k]}</p>
                <p className={`text-base font-semibold ${over ? 'text-danger-ink' : 'text-fg'}`}>
                  {used} / {max === null ? '∞' : max}
                </p>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">Muddat:</span>
        {data.months.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMonths(m)}
            aria-pressed={months === m}
            className={`px-3 py-1.5 rounded-xl border text-sm cursor-pointer transition ${
              months === m ? 'bg-primary text-white border-primary' : 'border-border text-fg-2 hover:bg-surface-2'
            }`}
          >
            {m} oy {DISCOUNT[m] && <span className="text-xs opacity-80">{DISCOUNT[m]}</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {data.plans.map((p) => {
          const isCurrent = p.key === current.key && current.source === 'PAID';
          const disc = months >= 12 ? 0.1 : months >= 6 ? 0.05 : 0;
          const total = Math.round((p.price * months * (1 - disc)) / 1000) * 1000;
          return (
            <Card key={p.key} className={p.key === 'PREMIUM' ? 'border-primary-line' : ''}>
              <h3 className="font-bold text-fg">{p.name}</h3>
              <p className="text-xs text-muted mt-0.5">{p.description}</p>
              <p className="mt-3 text-xl font-bold text-fg">
                {p.price ? money(p.price) : 'Bepul'}
                {p.price > 0 && <span className="text-xs font-normal text-muted"> / oy</span>}
              </p>
              <ul className="mt-3 space-y-1 text-sm text-fg-2">
                {(Object.keys(data.limitLabels) as LimitKey[]).map((k) => (
                  <li key={k}>
                    {data.limitLabels[k]}: <b>{p.limits[k] === null ? 'cheklovsiz' : p.limits[k]}</b>
                  </li>
                ))}
                {p.features.map((f) => (
                  <li key={f} className="flex gap-1.5">
                    <Check className="w-4 h-4 text-success-ink shrink-0 mt-0.5" />
                    {data.features[f]}
                  </li>
                ))}
              </ul>
              {p.price > 0 && data.enabled && (
                <Button
                  className="mt-4 w-full"
                  variant={p.key === 'PREMIUM' ? 'primary' : 'secondary'}
                  loading={busy === p.key}
                  onClick={() => request(p.key)}
                >
                  {isCurrent ? 'Uzaytirish' : 'Tanlash'} · {money(total)}
                </Button>
              )}
            </Card>
          );
        })}
      </div>

      <Card>
        <h2 className="text-base font-semibold text-fg flex items-center gap-2">
          <Receipt className="w-4 h-4" /> To&apos;lov so&apos;rovlari
        </h2>
        <p className="text-sm text-muted mt-1">
          So&apos;rov yuborgach, to&apos;lovni platforma administratoriga qiling
          {data.support ? <> (Telegram: <b>{data.support}</b>)</> : null}. To&apos;lov tasdiqlangach tarif o&apos;zi yoqiladi.
        </p>
        {data.invoices.length === 0 ? (
          <p className="text-sm text-muted mt-3">Hali so&apos;rov yo&apos;q.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border-subtle">
            {data.invoices.map((i) => (
              <li key={i.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-fg-2">
                  {date(i.createdAt)} · {data.plans.find((p) => p.key === i.plan)?.name || i.plan} · {i.months} oy ·{' '}
                  <b>{money(i.amount)}</b>
                </span>
                <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].text}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
