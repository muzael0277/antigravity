'use client';

import { useCallback, useEffect, useState } from 'react';
import { Building, Loader2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

interface Invoice {
  id: string;
  plan: string;
  months: number;
  amount: number;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  note: string | null;
  createdAt: string;
  paidAt: string | null;
  center: { id: string; name: string; phone: string | null };
}
interface CenterRow {
  id: string;
  name: string;
  phone: string | null;
  createdAt: string;
  plan: string;
  source: string;
  until: string | null;
}

const money = (n: number) => `${n.toLocaleString('ru-RU')} so'm`;
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('ru-RU') : '—');

/** Platforma egasi: to'lov so'rovlarini tasdiqlash va markazlar tariflari */
export default function PlatformManager() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [centers, setCenters] = useState<CenterRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchJson<{ invoices: Invoice[]; centers: CenterRow[]; error?: string }>('/api/platform/invoices').then(
      ({ ok, data }) => {
        if (!ok) return setError(data.error || "Ma'lumotni olib bo'lmadi");
        setInvoices(data.invoices);
        setCenters(data.centers);
      }
    );
  }, []);
  useEffect(load, [load]);

  async function act(id: string, action: 'pay' | 'cancel') {
    if (action === 'pay' && !window.confirm("To'lov olinganini tasdiqlaysizmi? Markaz tarifi yoqiladi.")) return;
    setBusy(id + action);
    const r = await sendJson(`/api/platform/invoices/${id}`, 'PATCH', { action });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setError('');
    load();
  }

  if (!invoices) {
    return error ? (
      <p role="alert" className="text-danger-ink text-sm">{error}</p>
    ) : (
      <div className="flex items-center gap-2 text-muted text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
      </div>
    );
  }

  const pending = invoices.filter((i) => i.status === 'PENDING');
  const closed = invoices.filter((i) => i.status !== 'PENDING');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Platforma"
        description="Markazlar tariflari va to'lov so'rovlari (faqat platforma egasi uchun)."
        icon={<Building className="w-5 h-5" />}
      />
      {error && <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</p>}

      <Card>
        <h2 className="text-base font-semibold text-fg">To&apos;lov kutilayotgan so&apos;rovlar ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="text-sm text-muted mt-2">Yangi so&apos;rov yo&apos;q.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border-subtle">
            {pending.map((i) => (
              <li key={i.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <span className="text-fg-2">
                  <b className="text-fg">{i.center.name}</b> {i.center.phone ? `(${i.center.phone})` : ''} · {i.plan} ·{' '}
                  {i.months} oy · <b>{money(i.amount)}</b> · {date(i.createdAt)}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="success" loading={busy === i.id + 'pay'} onClick={() => act(i.id, 'pay')}>
                    To&apos;landi
                  </Button>
                  <Button size="sm" variant="secondary" loading={busy === i.id + 'cancel'} onClick={() => act(i.id, 'cancel')}>
                    Bekor qilish
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-fg">Markazlar ({centers.length})</h2>
        <ul className="mt-3 divide-y divide-border-subtle">
          {centers.map((c) => (
            <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-fg-2">
                <b className="text-fg">{c.name}</b> {c.phone ? `· ${c.phone}` : ''} · ochilgan {date(c.createdAt)}
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={c.source === 'FREE' ? 'neutral' : 'primary'}>{c.plan}</Badge>
                <span className="text-xs text-muted">
                  {c.source === 'LEGACY' ? 'eski markaz' : c.source === 'TRIAL' ? 'sinov' : c.source === 'PAID' ? "to'langan" : 'bepul'}
                  {c.until ? `, ${date(c.until)} gacha` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {closed.length > 0 && (
        <Card>
          <h2 className="text-base font-semibold text-fg">Yopilgan so&apos;rovlar</h2>
          <ul className="mt-3 divide-y divide-border-subtle">
            {closed.slice(0, 50).map((i) => (
              <li key={i.id} className="py-2 flex flex-wrap justify-between gap-2 text-sm text-fg-2">
                <span>
                  {i.center.name} · {i.plan} · {i.months} oy · {money(i.amount)}
                </span>
                <Badge tone={i.status === 'PAID' ? 'success' : 'neutral'}>
                  {i.status === 'PAID' ? `To'langan ${date(i.paidAt)}` : 'Bekor qilingan'}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
