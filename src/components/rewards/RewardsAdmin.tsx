/* eslint-disable @next/next/no-img-element */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Award, Gift, Star } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { POINT_REASON_LABELS, REDEMPTION_LABELS } from '@/lib/gamify-core';

type Tab = 'board' | 'award' | 'items' | 'requests' | 'badges' | 'settings';
interface Row { studentId: string; fullName: string; studentCode: string | null; points: number; rank: number }
interface Item { id: string; name: string; description: string | null; coinPrice: number; stock: number; isActive: boolean; imageUrl: string | null; category: { id: string; name: string } | null }
interface Red { id: string; itemName: string; coinPrice: number; status: string; createdAt: string; studentName?: string; studentCode?: string | null }
interface Badge { id: string; name: string; icon: string; description: string | null; metric: string; threshold: number; isActive: boolean; awarded: number }
interface Stu { id: string; fullName: string; studentCode: string | null }

async function api<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

/** Xodim paneli: reyting, ball berish, sovg'alar, so'rovlar navbati, nishonlar, almashtirish kursi. O'qituvchi faqat ball beradi. */
export default function RewardsAdmin({ manage, canAward }: { manage: boolean; canAward: boolean }) {
  const [tab, setTab] = useState<Tab>(manage ? 'board' : 'award');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [rows, setRows] = useState<Row[]>([]);
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('month');
  const [items, setItems] = useState<Item[]>([]);
  const [reds, setReds] = useState<Red[]>([]);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [rate, setRate] = useState('10');

  // Ball berish
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Stu[]>([]);
  const [picked, setPicked] = useState<Stu[]>([]);
  const [amount, setAmount] = useState('5');
  const [reason, setReason] = useState('MANUAL');
  const [note, setNote] = useState('');

  // Yangi sovg'a / nishon
  const [iName, setIName] = useState('');
  const [iPrice, setIPrice] = useState('10');
  const [iStock, setIStock] = useState('5');
  const [bName, setBName] = useState('');
  const [bThreshold, setBThreshold] = useState('100');

  const flash = (ok: boolean, text: string) => { if (ok) { setMsg(text); setErr(''); } else { setErr(text); setMsg(''); } };

  const loadBoard = useCallback(async (p: string) => {
    const r = await api<{ rows?: Row[] }>(`/api/gamification/leaderboard?period=${p}`);
    if (r.ok) setRows(r.data.rows ?? []);
  }, []);
  const loadItems = useCallback(async () => { const r = await api<{ items?: Item[] }>('/api/rewards/items'); if (r.ok) setItems(r.data.items ?? []); }, []);
  const loadReds = useCallback(async () => { const r = await api<{ redemptions?: Red[] }>('/api/rewards/redemptions'); if (r.ok) setReds(r.data.redemptions ?? []); }, []);
  const loadBadges = useCallback(async () => { const r = await api<{ badges?: Badge[] }>('/api/gamification/badges'); if (r.ok) setBadges(r.data.badges ?? []); }, []);

  useEffect(() => {
    api<{ rows?: Row[] }>(`/api/gamification/leaderboard?period=${period}`).then((r) => { if (r.ok) setRows(r.data.rows ?? []); });
  }, [period]);
  useEffect(() => {
    if (!manage) return;
    api<{ items?: Item[] }>('/api/rewards/items').then((r) => { if (r.ok) setItems(r.data.items ?? []); });
    api<{ redemptions?: Red[] }>('/api/rewards/redemptions').then((r) => { if (r.ok) setReds(r.data.redemptions ?? []); });
    api<{ badges?: Badge[] }>('/api/gamification/badges').then((r) => { if (r.ok) setBadges(r.data.badges ?? []); });
    api<{ config?: { pointsPerCoin: number } }>('/api/gamification/settings').then((r) => { if (r.ok && r.data.config) setRate(String(r.data.config.pointsPerCoin)); });
  }, [manage]);

  async function search(value: string) {
    setQ(value);
    if (value.trim().length < 2) { setFound([]); return; }
    const r = await api<{ items?: Stu[] }>(`/api/students?q=${encodeURIComponent(value.trim())}&pageSize=8`);
    if (r.ok) setFound(r.data.items ?? []);
  }

  async function run(fn: () => Promise<{ ok: boolean; data: { error?: string } }>, okText: string, after?: () => Promise<void>) {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    flash(r.ok, r.ok ? okText : (r.data.error ?? 'Xatolik'));
    if (r.ok && after) await after();
    return r.ok;
  }

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'board', label: 'Reyting', show: manage },
    { id: 'award', label: 'Ball berish', show: canAward },
    { id: 'items', label: "Sovg'alar", show: manage },
    { id: 'requests', label: "So'rovlar", show: manage },
    { id: 'badges', label: 'Nishonlar', show: manage },
    { id: 'settings', label: 'Sozlama', show: manage },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Ball va sovg'alar" description="O'quvchilarni rag'batlantirish: ball, tanga, nishon va sovg'alar" icon={<Star className="w-5 h-5" />} />
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm ${tab === t.id ? 'border-b-2 border-primary font-medium' : 'text-muted'}`}>
            {t.label}{t.id === 'requests' && reds.filter((r) => r.status === 'PENDING').length > 0 ? ` (${reds.filter((r) => r.status === 'PENDING').length})` : ''}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-ink">{msg}</p>}

      {tab === 'board' && manage && (
        <Card className="p-4">
          <div className="mb-3 flex gap-2">
            {(['week', 'month', 'all'] as const).map((p) => <Button key={p} size="sm" variant={period === p ? 'primary' : 'ghost'} onClick={() => setPeriod(p)}>{p === 'week' ? 'Hafta' : p === 'month' ? 'Oy' : 'Hammasi'}</Button>)}
          </div>
          {rows.length === 0 ? <EmptyState title="Hali ball yo'q" description="Ball bering — reyting shu yerda ko'rinadi." /> : (
            <ol className="space-y-1 text-sm" data-testid="admin-board">
              {rows.map((r) => <li key={r.studentId} className="flex justify-between rounded px-2 py-1 hover:bg-surface-2"><span>{r.rank}. {r.fullName} {r.studentCode && <span className="text-xs text-muted">{r.studentCode}</span>}</span><b>{r.points}</b></li>)}
            </ol>
          )}
        </Card>
      )}

      {tab === 'award' && canAward && (
        <Card className="space-y-3 p-4">
          <h2 className="flex items-center gap-2 font-semibold"><Award className="h-4 w-4" /> Ball berish</h2>
          <input aria-label="O'quvchi qidirish" className={inputClass} placeholder="O'quvchi ismi yoki ID (kamida 2 belgi)" value={q} onChange={(e) => void search(e.target.value)} />
          {found.length > 0 && (
            <ul className="rounded-lg border border-border text-sm">
              {found.filter((f) => !picked.some((p) => p.id === f.id)).map((f) => <li key={f.id}><button className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => { setPicked([...picked, f]); setQ(''); setFound([]); }}>{f.fullName} <span className="text-xs text-muted">{f.studentCode}</span></button></li>)}
            </ul>
          )}
          <div className="flex flex-wrap gap-1" data-testid="picked">
            {picked.map((p) => <span key={p.id} className="rounded-full bg-surface-2 px-3 py-1 text-sm">{p.fullName} <button aria-label="Olib tashlash" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>×</button></span>)}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input aria-label="Ball" type="number" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <select aria-label="Sabab" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
              {['MANUAL', 'ATTENDANCE', 'HOMEWORK', 'EXAM', ...(manage ? ['ADJUST'] : [])].map((r) => <option key={r} value={r}>{POINT_REASON_LABELS[r]}</option>)}
            </select>
            <input aria-label="Izoh" className={inputClass} placeholder="Izoh (ixtiyoriy)" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button loading={busy} disabled={picked.length === 0 || !Number.isInteger(Number(amount)) || Number(amount) === 0}
            onClick={() => void run(() => api('/api/gamification/points', 'POST', { studentIds: picked.map((p) => p.id), amount: Number(amount), reason, note }), 'Ball berildi', async () => { setPicked([]); await loadBoard(period); })}>
            Berish ({picked.length})
          </Button>
        </Card>
      )}

      {tab === 'items' && manage && (
        <div className="space-y-3">
          <Card className="space-y-2 p-4">
            <h2 className="flex items-center gap-2 font-semibold"><Gift className="h-4 w-4" /> Yangi sovg&apos;a</h2>
            <div className="grid gap-2 sm:grid-cols-4">
              <input aria-label="Sovg'a nomi" className={inputClass} placeholder="Nomi" value={iName} onChange={(e) => setIName(e.target.value)} />
              <input aria-label="Narxi (tanga)" type="number" min={1} className={inputClass} value={iPrice} onChange={(e) => setIPrice(e.target.value)} />
              <input aria-label="Soni" type="number" min={0} className={inputClass} value={iStock} onChange={(e) => setIStock(e.target.value)} />
              <Button loading={busy} disabled={!iName.trim()} onClick={() => void run(() => api('/api/rewards/items', 'POST', { name: iName, coinPrice: Number(iPrice), stock: Number(iStock) }), "Sovg'a qo'shildi", async () => { setIName(''); await loadItems(); })}>Qo&apos;shish</Button>
            </div>
          </Card>
          {items.length === 0 ? <EmptyState title="Sovg'a yo'q" description="Birinchi sovg'ani qo'shing." /> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="admin-items">
              {items.map((i) => (
                <Card key={i.id} className="space-y-2 p-3">
                  {i.imageUrl && <img src={i.imageUrl} alt="" className="h-28 w-full rounded-lg object-cover" />}
                  <p className="font-medium">{i.name} {!i.isActive && <span className="text-xs text-muted">(o&apos;chirilgan)</span>}</p>
                  <p className="text-sm text-muted">{i.coinPrice} tanga · {i.stock} dona</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer rounded-lg border border-border px-2 py-1 text-xs">Rasm
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => {
                        const f = e.target.files?.[0]; if (!f) return;
                        const fd = new FormData(); fd.append('file', f);
                        setBusy(true);
                        void fetch(`/api/rewards/items/${i.id}/image`, { method: 'POST', body: fd }).then(async (res) => { setBusy(false); const j = (await res.json().catch(() => ({}))) as { error?: string }; flash(res.ok, res.ok ? 'Rasm yuklandi' : (j.error ?? 'Xatolik')); await loadItems(); });
                      }} />
                    </label>
                    <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/api/rewards/items/${i.id}`, 'PATCH', { isActive: !i.isActive }), i.isActive ? "O'chirildi" : 'Yoqildi', loadItems)}>{i.isActive ? "O'chirish" : 'Yoqish'}</Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'requests' && manage && (
        <Card className="p-4">
          {reds.length === 0 ? <EmptyState title="So'rov yo'q" description="O'quvchilar sovg'a so'raganda shu yerda ko'rinadi." /> : (
            <ul className="space-y-2 text-sm" data-testid="admin-requests">
              {reds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                  <span>{r.studentName} <span className="text-xs text-muted">{r.studentCode}</span> — {r.itemName} ({r.coinPrice} tanga) <span className="rounded bg-surface-2 px-2 py-0.5 text-xs">{REDEMPTION_LABELS[r.status] ?? r.status}</span></span>
                  <span className="flex flex-wrap gap-1">
                    {r.status === 'PENDING' && <Button size="sm" onClick={() => void run(() => api(`/api/rewards/redemptions/${r.id}`, 'PATCH', { action: 'approve' }), 'Tasdiqlandi', loadReds)}>Tasdiqlash</Button>}
                    {r.status === 'APPROVED' && <Button size="sm" onClick={() => void run(() => api(`/api/rewards/redemptions/${r.id}`, 'PATCH', { action: 'deliver' }), 'Topshirildi', loadReds)}>Topshirildi</Button>}
                    {(r.status === 'PENDING' || r.status === 'APPROVED') && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/api/rewards/redemptions/${r.id}`, 'PATCH', { action: 'reject' }), "Rad etildi, tangalar qaytarildi", loadReds)}>Rad etish</Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'badges' && manage && (
        <div className="space-y-3">
          <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Yangi nishon (jami ball chegarasi bo&apos;yicha avtomatik)</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <input aria-label="Nishon nomi" className={inputClass} placeholder="Nomi" value={bName} onChange={(e) => setBName(e.target.value)} />
              <input aria-label="Ball chegarasi" type="number" min={1} className={inputClass} value={bThreshold} onChange={(e) => setBThreshold(e.target.value)} />
              <Button loading={busy} disabled={!bName.trim()} onClick={() => void run(() => api('/api/gamification/badges', 'POST', { name: bName, metric: 'POINTS_EARNED', threshold: Number(bThreshold) }), "Nishon qo'shildi", async () => { setBName(''); await loadBadges(); })}>Qo&apos;shish</Button>
            </div>
          </Card>
          <Card className="p-4">
            {badges.length === 0 ? <p className="text-sm text-muted">Nishon yo&apos;q</p> : (
              <ul className="space-y-1 text-sm" data-testid="admin-badges">
                {badges.map((b) => <li key={b.id}>{b.icon} {b.name} — {b.metric === 'POINTS_EARNED' ? `${b.threshold} ball` : "qo'lda"} · berilgan: {b.awarded}</li>)}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'settings' && manage && (
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">Almashtirish kursi</h2>
          <div className="flex items-center gap-2">
            <input aria-label="Ball / tanga" type="number" min={1} className={`${inputClass} w-28`} value={rate} onChange={(e) => setRate(e.target.value)} />
            <span className="text-sm text-muted">ball = 1 tanga</span>
            <Button loading={busy} onClick={() => void run(() => api('/api/gamification/settings', 'PUT', { pointsPerCoin: Number(rate) }), 'Saqlandi')}>Saqlash</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
