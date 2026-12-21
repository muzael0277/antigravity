/* eslint-disable @next/next/no-img-element */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Coins, Gift, Star, Trophy } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { COIN_KIND_LABELS, POINT_REASON_LABELS, REDEMPTION_LABELS } from '@/lib/gamify-core';

interface Me {
  points: number; coins: number; earned: number; pointsPerCoin: number; canConvert: boolean;
  badges: { id: string; name: string; icon: string; description: string | null }[];
  pointHistory: { id: string; amount: number; reason: string; note: string | null; createdAt: string }[];
  coinHistory: { id: string; amount: number; kind: string; note: string | null; createdAt: string }[];
  redemptions: { id: string; itemName: string; coinPrice: number; status: string; createdAt: string }[];
  rank: { rank: number; points: number; of: number } | null;
  top: { rank: number; name: string; points: number; me: boolean }[];
}
interface Item { id: string; name: string; description: string | null; coinPrice: number; stock: number; category: { name: string } | null; imageUrl: string | null }

const fmtDate = (s: string) => new Date(s).toLocaleDateString('uz-UZ', { timeZone: 'Asia/Tashkent' });

/** O'quvchi: ball, tanga, nishonlar, reyting, sovg'alar do'koni, so'rovlar. Ota-ona — farzandi ma'lumotini faqat ko'radi. */
export default function StudentRewards({ isParent }: { isParent: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [coinsToConvert, setCoinsToConvert] = useState('1');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetchJson<Me & { error?: string }>('/api/gamification/me');
    if (r.ok) setMe(r.data); else setErr(r.data.error ?? "Yuklab bo'lmadi");
    if (!isParent) {
      const it = await fetchJson<{ items?: Item[] }>('/api/rewards/items');
      if (it.ok) setItems(it.data.items ?? []);
    }
  }, [isParent]);

  useEffect(() => {
    fetchJson<Me & { error?: string }>('/api/gamification/me').then((r) => {
      if (r.ok) setMe(r.data); else setErr(r.data.error ?? "Yuklab bo'lmadi");
    });
    if (!isParent) fetchJson<{ items?: Item[] }>('/api/rewards/items').then((it) => { if (it.ok) setItems(it.data.items ?? []); });
  }, [isParent]);

  async function call(url: string, method: string, body: unknown, ok: string) {
    setBusy(true); setErr(''); setMsg('');
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (res.ok) setMsg(ok); else setErr(j.error ?? 'Xatolik');
    await load();
  }

  if (!me) return <div className="p-6 text-sm text-muted">{err || 'Yuklanmoqda…'}</div>;
  const coinsN = Number(coinsToConvert);
  const cost = Number.isInteger(coinsN) && coinsN > 0 ? coinsN * me.pointsPerCoin : 0;

  return (
    <div className="space-y-4">
      <PageHeader title="Ball va sovg'alar" description="Ball to'plang, tangaga almashtiring va sovg'alar oling" icon={<Star className="w-5 h-5" />} />
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-ink">{msg}</p>}

      <div className="grid gap-3 sm:grid-cols-3" data-testid="reward-balances">
        <Card className="p-4"><p className="text-xs text-muted">Ball</p><p className="text-2xl font-bold" data-testid="points">{me.points}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Tanga</p><p className="text-2xl font-bold" data-testid="coins">{me.coins}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Reytingdagi o&apos;rin (shu oy)</p><p className="text-2xl font-bold">{me.rank ? `${me.rank.rank} / ${me.rank.of}` : '—'}</p></Card>
      </div>

      {me.canConvert && (
        <Card className="space-y-2 p-4">
          <h2 className="flex items-center gap-2 font-semibold"><Coins className="h-4 w-4" /> Ballni tangaga almashtirish</h2>
          <p className="text-sm text-muted">Kurs: {me.pointsPerCoin} ball = 1 tanga.</p>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Tanga soni" type="number" min={1} className="w-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm" value={coinsToConvert} onChange={(e) => setCoinsToConvert(e.target.value)} />
            <span className="text-sm text-muted">= {cost} ball</span>
            <Button loading={busy} disabled={cost === 0 || cost > me.points} onClick={() => void call('/api/gamification/convert', 'POST', { coins: coinsN }, 'Almashtirildi')}>Almashtirish</Button>
          </div>
        </Card>
      )}

      {me.badges.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Nishonlar</h2>
          <ul className="flex flex-wrap gap-2" data-testid="badges">
            {me.badges.map((b) => <li key={b.id} title={b.description ?? ''} className="rounded-full border border-border bg-surface-2 px-3 py-1 text-sm">{b.icon} {b.name}</li>)}
          </ul>
        </Card>
      )}

      {!isParent && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><Gift className="h-4 w-4" /> Sovg&apos;alar do&apos;koni</h2>
          {items.length === 0 ? <EmptyState title="Hozircha sovg'a yo'q" description="Markaz sovg'alar qo'shgach shu yerda ko'rinadi." /> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="shop">
              {items.map((i) => (
                <Card key={i.id} className="space-y-2 p-3">
                  {i.imageUrl && <img src={i.imageUrl} alt="" className="h-32 w-full rounded-lg object-cover" />}
                  <p className="font-medium">{i.name}</p>
                  {i.description && <p className="text-xs text-muted">{i.description}</p>}
                  <p className="text-sm">{i.coinPrice} tanga · <span className="text-muted">{i.stock > 0 ? `${i.stock} dona` : 'tugagan'}</span></p>
                  <Button size="sm" loading={busy} disabled={i.stock < 1 || me.coins < i.coinPrice} onClick={() => void call('/api/rewards/redemptions', 'POST', { itemId: i.id }, "So'rov yuborildi")}>So&apos;rash</Button>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      <Card className="p-4">
        <h2 className="mb-2 font-semibold">So&apos;rovlarim</h2>
        {me.redemptions.length === 0 ? <p className="text-sm text-muted">So&apos;rov yo&apos;q</p> : (
          <ul className="space-y-1 text-sm" data-testid="my-redemptions">
            {me.redemptions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{r.itemName} · {r.coinPrice} tanga · {fmtDate(r.createdAt)}</span>
                <span className="flex items-center gap-2"><span className="rounded bg-surface-2 px-2 py-0.5 text-xs">{REDEMPTION_LABELS[r.status] ?? r.status}</span>
                  {!isParent && r.status === 'PENDING' && <Button size="sm" variant="ghost" onClick={() => void call(`/api/rewards/redemptions/${r.id}`, 'PATCH', { action: 'cancel' }, "So'rov bekor qilindi, tangalar qaytarildi")}>Bekor qilish</Button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><Trophy className="h-4 w-4" /> Reyting (shu oy)</h2>
          <ol className="space-y-1 text-sm" data-testid="leaderboard">
            {me.top.map((t, i) => <li key={i} className={`flex justify-between rounded px-2 py-1 ${t.me ? 'bg-primary-soft font-medium' : ''}`}><span>{t.rank}. {t.name}</span><span>{t.points}</span></li>)}
            {me.top.length === 0 && <li className="text-muted">Hali ball yo&apos;q</li>}
          </ol>
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Tarix</h2>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {[...me.pointHistory.map((p) => ({ id: p.id, at: p.createdAt, text: `${p.amount > 0 ? '+' : ''}${p.amount} ball — ${POINT_REASON_LABELS[p.reason] ?? p.reason}${p.note ? ` (${p.note})` : ''}` })),
              ...me.coinHistory.map((c) => ({ id: c.id, at: c.createdAt, text: `${c.amount > 0 ? '+' : ''}${c.amount} tanga — ${COIN_KIND_LABELS[c.kind] ?? c.kind}${c.note ? ` (${c.note})` : ''}` }))]
              .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40).map((h) => <li key={h.id} className="flex justify-between gap-2"><span>{h.text}</span><span className="shrink-0 text-xs text-muted">{fmtDate(h.at)}</span></li>)}
          </ul>
        </Card>
      </div>
    </div>
  );
}
