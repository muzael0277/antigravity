'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Archive } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { ARCHIVE_LABELS, FLAG_TYPES, SNAPSHOT_TYPES, REASON_KINDS, REASON_LABELS, formatBytes, type ArchiveType, type ReasonKind } from '@/lib/archive-core';

type Tab = 'archive' | 'reasons' | 'system';
interface Item { id: string; type: ArchiveType; label: string; detail: string | null; archivedAt: string | null; reason: string | null }
interface Reason { id: string; name: string; isActive: boolean }
interface Sys {
  storage: { bytes: number; files: number; largest: number };
  rows: Record<string, number>;
  jobs: { recent: { id: string; name: string; trigger: string; status: string; startedAt: string; processed: number; failed: number }[]; problems7d: number };
  integrations: { telegramBot: { connected: boolean; username: string | null; aiReply: boolean }; sms: { connected: boolean; source: string | null; dryRun: boolean }; social: { channel: string; enabled: boolean }[]; cron: { secretSet: boolean }; appUrl: { set: boolean } };
  messages: { byChannel: Record<string, Record<string, number>>; failed: { id: string; channel: string; recipientName: string | null; error: string | null; createdAt: string }[] };
  finance: { voidedPayments: number; refunds: number };
}

async function api<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}
const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short' }) : '—');
const JOB_STATUS: Record<string, string> = { SUCCESS: 'Muvaffaqiyatli', PARTIAL: 'Qisman', FAILED: 'Xato', RUNNING: 'Ishlayapti' };
const MSG_STATUS: Record<string, string> = { SENT: 'Yuborildi', DRY_RUN: 'Sinov', FAILED: 'Xato', PENDING: 'Kutmoqda', SKIPPED: "O'tkazib yuborildi" };

export default function ArchiveHub() {
  const [tab, setTab] = useState<Tab>('archive');
  const [type, setType] = useState<ArchiveType | ''>('');
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [sys, setSys] = useState<Sys | null>(null);
  const [rkind, setRkind] = useState<ReasonKind>('DEPARTURE');
  const [reasons, setReasons] = useState<Reason[]>([]);
  const [newReason, setNewReason] = useState('');

  const flash = (ok: boolean, text: string) => { setMsg(ok ? text : ''); setErr(ok ? '' : text); };

  const loadArchive = useCallback(async () => {
    const r = await api<{ items?: Item[]; counts?: Record<string, number> }>('/api/archive');
    if (r.ok) { setItems(r.data.items ?? []); setCounts(r.data.counts ?? {}); } else setErr(r.data.error ?? 'Xatolik');
    setLoaded(true);
  }, []);
  const loadReasons = useCallback(async (k: ReasonKind) => {
    const r = await api<{ reasons?: Reason[] }>(`/api/archive/reasons?kind=${k}&all=1`);
    if (r.ok) setReasons(r.data.reasons ?? []);
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ items?: Item[]; counts?: Record<string, number> }>('/api/archive').then((r) => {
      if (!alive) return;
      if (r.ok) { setItems(r.data.items ?? []); setCounts(r.data.counts ?? {}); } else setErr(r.data.error ?? 'Xatolik');
      setLoaded(true);
    });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (tab !== 'reasons') return;
    let alive = true;
    api<{ reasons?: Reason[] }>(`/api/archive/reasons?kind=${rkind}&all=1`).then((r) => { if (alive && r.ok) setReasons(r.data.reasons ?? []); });
    return () => { alive = false; };
  }, [tab, rkind]);
  useEffect(() => {
    if (tab !== 'system') return;
    let alive = true;
    api<Sys>('/api/archive/system').then((r) => { if (alive && r.ok) setSys(r.data); });
    return () => { alive = false; };
  }, [tab]);

  async function restore(it: Item) {
    if (!window.confirm(`"${it.label}" ni tiklaysizmi?`)) return;
    setBusyId(it.id);
    const r = await api<{ summary?: string }>('/api/archive/restore', 'POST', { type: it.type, id: it.id });
    setBusyId('');
    flash(r.ok, r.ok ? (r.data.summary ?? 'Tiklandi') : (r.data.error ?? 'Xatolik'));
    if (r.ok) await loadArchive();
  }
  async function addReason() {
    const r = await api('/api/archive/reasons', 'POST', { kind: rkind, name: newReason });
    flash(r.ok, r.ok ? "Sabab qo'shildi" : (r.data.error ?? 'Xatolik'));
    if (r.ok) { setNewReason(''); await loadReasons(rkind); }
  }
  async function toggleReason(x: Reason) {
    const r = await api(`/api/archive/reasons/${x.id}`, 'PATCH', { isActive: !x.isActive });
    flash(r.ok, r.ok ? 'Saqlandi' : (r.data.error ?? 'Xatolik'));
    if (r.ok) await loadReasons(rkind);
  }

  const shown = items.filter((i) => !type || i.type === type);
  const tabs: { id: Tab; label: string }[] = [{ id: 'archive', label: 'Arxiv' }, { id: 'reasons', label: 'Sabablar' }, { id: 'system', label: 'Tizim holati' }];

  return (
    <div className="space-y-4">
      <PageHeader icon={<Archive className="h-5 w-5" />} title="Markaziy arxiv" description="Arxivlangan va o'chirilgan yozuvlarni tiklash, sabablar katalogi, tizim holati" />
      <div role="tablist" className="flex gap-1 border-b border-border">
        {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm ${tab === t.id ? 'border-b-2 border-brand font-medium' : 'text-fg-2'}`}>{t.label}</button>)}
      </div>
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-ink">{msg}</p>}

      {tab === 'archive' && (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Tur">
            <button type="button" onClick={() => setType('')} aria-pressed={type === ''} className={`rounded-full border px-3 py-1 text-xs ${type === '' ? 'border-brand bg-brand-soft' : 'border-border'}`}>Hammasi ({items.length})</button>
            {[...FLAG_TYPES, ...SNAPSHOT_TYPES].map((t) => (
              <button key={t} type="button" onClick={() => setType(t)} aria-pressed={type === t} className={`rounded-full border px-3 py-1 text-xs ${type === t ? 'border-brand bg-brand-soft' : 'border-border'}`}>{ARCHIVE_LABELS[t]} ({counts[t] ?? 0})</button>
            ))}
          </div>
          {!loaded ? <p className="text-sm text-muted">Yuklanmoqda...</p> : shown.length === 0 ? (
            <EmptyState title="Arxiv bo'sh" description="Arxivlangan yoki o'chirilgan yozuvlar shu yerda ko'rinadi." />
          ) : (
            <ul className="divide-y divide-border text-sm" data-testid="archive-list">
              {shown.map((it) => (
                <li key={`${it.type}-${it.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{it.label} <span className="text-xs font-normal text-muted">· {ARCHIVE_LABELS[it.type]}</span></p>
                    <p className="text-xs text-muted break-words">{[it.detail, it.reason && `Sabab: ${it.reason}`, dt(it.archivedAt)].filter(Boolean).join(' · ')}</p>
                  </div>
                  <Button size="sm" variant="ghost" loading={busyId === it.id} onClick={() => void restore(it)}>Tiklash</Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">Moliyaviy yozuvlar (to&apos;lov, qaytarish, hisob) o&apos;chirilmaydi va bu yerda emas: ular bekor qilish yoki qaytarish orqali, tarixi saqlangan holda yuritiladi.</p>
        </Card>
      )}

      {tab === 'reasons' && (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Sabab turi">
            {REASON_KINDS.map((k) => <button key={k} type="button" onClick={() => setRkind(k)} aria-pressed={rkind === k} className={`rounded-full border px-3 py-1 text-xs ${rkind === k ? 'border-brand bg-brand-soft' : 'border-border'}`}>{REASON_LABELS[k]}</button>)}
          </div>
          <ul className="divide-y divide-border text-sm" data-testid="reason-list">
            {reasons.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                <span className={x.isActive ? '' : 'text-muted line-through'}>{x.name}</span>
                <Button size="sm" variant="ghost" onClick={() => void toggleReason(x)}>{x.isActive ? "O'chirib qo'yish" : 'Qayta yoqish'}</Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Yangi sabab" className={`${inputClass} w-72 max-w-full`} placeholder="Yangi sabab nomi" value={newReason} maxLength={80} onChange={(e) => setNewReason(e.target.value)} />
            <Button disabled={newReason.trim().length < 2} onClick={() => void addReason()}>Qo&apos;shish</Button>
          </div>
          <p className="text-xs text-muted">Sabab o&apos;chirib qo&apos;yilsa, eski yozuvlardagi matn o&apos;zgarmaydi. Lid rad etish sabablari — <Link className="underline" href="/dashboard/leads">Lidlar → sozlamalar</Link>da.</p>
        </Card>
      )}

      {tab === 'system' && (!sys ? <p className="text-sm text-muted">Yuklanmoqda...</p> : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="space-y-1 p-4" data-testid="sys-storage">
            <h2 className="font-semibold">Xotira</h2>
            <p className="text-2xl font-semibold">{formatBytes(sys.storage.bytes)}</p>
            <p className="text-sm text-muted">{sys.storage.files} ta fayl (rasm, hujjat, ilova), eng kattasi {formatBytes(sys.storage.largest)}</p>
            <p className="text-sm text-muted">O&apos;quvchi {sys.rows.students} · guruh {sys.rows.groups} · to&apos;lov {sys.rows.payments} · xabar {sys.rows.messages} · faollik yozuvi {sys.rows.audit}</p>
            <p className="text-xs text-muted">Bekor qilingan to&apos;lovlar: {sys.finance.voidedPayments}, qaytarishlar: {sys.finance.refunds} (o&apos;chirilmaydi, tarixda saqlanadi).</p>
          </Card>
          <Card className="space-y-1 p-4" data-testid="sys-integrations">
            <h2 className="font-semibold">Integratsiyalar</h2>
            <ul className="space-y-1 text-sm">
              <li>Telegram bot: {sys.integrations.telegramBot.connected ? `ulangan${sys.integrations.telegramBot.username ? ` (@${sys.integrations.telegramBot.username})` : ''}` : 'ulanmagan'}</li>
              <li>SMS: {sys.integrations.sms.connected ? 'ulangan' : 'ulanmagan'}{sys.integrations.sms.dryRun ? ' · sinov rejimi (haqiqiy SMS yuborilmaydi)' : ''}</li>
              <li>Ijtimoiy tarmoq: {sys.integrations.social.length ? sys.integrations.social.map((s) => `${s.channel}${s.enabled ? '' : ' (o\'chiq)'}`).join(', ') : 'ulanmagan'}</li>
              <li>Avtomatik vazifalar kaliti (CRON_SECRET): {sys.integrations.cron.secretSet ? "o'rnatilgan" : "o'rnatilmagan — fon vazifalari ishlamaydi"}</li>
              <li>Sayt manzili (APP_URL): {sys.integrations.appUrl.set ? "o'rnatilgan" : "o'rnatilmagan"}</li>
            </ul>
          </Card>
          <Card className="space-y-2 p-4" data-testid="sys-jobs">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Fon vazifalari</h2><Link className="text-xs underline" href="/dashboard/jobs">Batafsil</Link></div>
            <p className="text-sm text-muted">So&apos;nggi 7 kunda muammoli: {sys.jobs.problems7d}</p>
            {sys.jobs.recent.length === 0 ? <p className="text-sm text-muted">Hali ishga tushmagan.</p> : (
              <ul className="divide-y divide-border text-sm">
                {sys.jobs.recent.map((j) => <li key={j.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span className="break-words">{j.name} <span className="text-xs text-muted">· {j.trigger}</span></span><span className={j.status === 'FAILED' ? 'text-danger-ink' : ''}>{JOB_STATUS[j.status] ?? j.status} · {dt(j.startedAt)}</span></li>)}
              </ul>
            )}
          </Card>
          <Card className="space-y-2 p-4" data-testid="sys-messages">
            <h2 className="font-semibold">Xabar yetkazish (7 kun)</h2>
            {Object.keys(sys.messages.byChannel).length === 0 ? <p className="text-sm text-muted">Xabar yuborilmagan.</p> : (
              <ul className="text-sm">
                {Object.entries(sys.messages.byChannel).map(([ch, st]) => <li key={ch}>{ch}: {Object.entries(st).map(([s, n]) => `${MSG_STATUS[s] ?? s} ${n}`).join(' · ')}</li>)}
              </ul>
            )}
            {sys.messages.failed.length > 0 && (
              <div>
                <p className="text-xs font-medium text-danger-ink">Oxirgi xatolar</p>
                <ul className="divide-y divide-border text-sm">
                  {sys.messages.failed.map((f) => <li key={f.id} className="py-1 break-words">{f.channel} · {f.recipientName ?? '—'} · {f.error ?? 'xato'} <span className="text-xs text-muted">{dt(f.createdAt)}</span></li>)}
                </ul>
              </div>
            )}
          </Card>
        </div>
      ))}
    </div>
  );
}
