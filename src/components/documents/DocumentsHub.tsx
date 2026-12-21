'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { printHtml } from '@/lib/print-html';
import { getReceiptPaper, setReceiptPaper } from '@/lib/receipt-print';
import { PAPER_LABELS, PAPER_WINDOW, type DocKind, type DocOptions, type Paper } from '@/lib/document-core';

type Tab = 'create' | 'templates' | 'history';
interface KindInfo {
  kind: DocKind; label: string; editable: boolean; papers: Paper[]; fields: { key: string; label: string }[]; placeholders: string[];
  title: string; body: string; options: DocOptions; custom: boolean; defaultTitle: string; defaultBody: string;
}
interface Stu { id: string; fullName: string; studentCode: string | null }
interface Par { id: string; fullName: string; phone: string | null }
interface Grp { id: string; name: string }
interface Issued { id: string; kind: string; kindLabel: string; number: string; holderName: string; revokedAt: string | null; printCount: number; createdAt: string }
interface Built { id: string | null; number: string | null; holder: string; html: string }

async function api<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}
const HOLDER: Record<DocKind, 'student' | 'parent' | 'group' | 'none'> = { STUDENT_ID_CARD: 'student', PARENT_LOGIN_CARD: 'parent', OFFER: 'none', CERTIFICATE: 'student', DIPLOMA: 'student', ATTENDANCE_SHEET: 'group' };

/** Hujjat generatori: sertifikat, diplom, ID karta, ota-ona kartasi, oferta, davomat varag'i. Chek qog'ozi o'lchami shu kompyuter uchun. */
export default function DocumentsHub({ canIssue, canView, canAdmin, canGroups }: { canIssue: boolean; canView: boolean; canAdmin: boolean; canGroups: boolean }) {
  const [tab, setTab] = useState<Tab>('create');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const flash = (ok: boolean, text: string) => { if (ok) { setMsg(text); setErr(''); } else { setErr(text); setMsg(''); } };

  const [kinds, setKinds] = useState<KindInfo[]>([]);
  const [hasLogo, setHasLogo] = useState(false);
  const [director, setDirector] = useState('');
  const [kind, setKind] = useState<DocKind>('CERTIFICATE');
  const info = kinds.find((k) => k.kind === kind);
  const holder = HOLDER[kind];

  // yaratish
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Stu[]>([]);
  const [picked, setPicked] = useState<Stu[]>([]);
  const [parents, setParents] = useState<Par[]>([]);
  const [parentId, setParentId] = useState('');
  const [groups, setGroups] = useState<Grp[]>([]);
  const [groupId, setGroupId] = useState('');
  const [params, setParams] = useState<Record<string, string>>({});
  const [previewHtml, setPreviewHtml] = useState('');
  const [receiptPaper, setReceiptPaperState] = useState<'58' | '80' | 'A5' | 'A4'>('80');
  // shablon
  const [tTitle, setTTitle] = useState('');
  const [tBody, setTBody] = useState('');
  const [tOpts, setTOpts] = useState<DocOptions | null>(null);
  // tarix
  const [issued, setIssued] = useState<Issued[]>([]);
  const [hq, setHq] = useState('');

  const loadKinds = useCallback(async () => {
    const r = await api<{ kinds?: KindInfo[]; settings?: { directorName: string | null; hasLogo: boolean } }>('/api/documents/templates');
    if (r.ok) { setKinds(r.data.kinds ?? []); setHasLogo(!!r.data.settings?.hasLogo); setDirector(r.data.settings?.directorName ?? ''); }
  }, []);
  useEffect(() => {
    api<{ kinds?: KindInfo[]; settings?: { directorName: string | null; hasLogo: boolean } }>('/api/documents/templates').then((r) => {
      if (r.ok) { setKinds(r.data.kinds ?? []); setHasLogo(!!r.data.settings?.hasLogo); setDirector(r.data.settings?.directorName ?? ''); }
    });
    Promise.resolve().then(() => setReceiptPaperState(getReceiptPaper()));
    if (canGroups) api<{ groups?: Grp[] }>('/api/groups').then((r) => { if (r.ok) setGroups(r.data.groups ?? []); });
    if (canView) api<{ links?: { parent: Par }[] }>('/api/parent-links').then((r) => {
      if (r.ok) setParents([...new Map((r.data.links ?? []).map((l) => [l.parent.id, l.parent])).values()]);
    });
  }, [canGroups, canView]);
  useEffect(() => {
    if (!info) return;
    Promise.resolve().then(() => { setTTitle(info.title); setTBody(info.body); setTOpts(info.options); setPreviewHtml(''); });
  }, [info]);
  useEffect(() => {
    if (tab !== 'history' || !canView) return;
    const t = setTimeout(() => {
      api<{ items?: Issued[] }>(`/api/documents/issued?q=${encodeURIComponent(hq.trim())}`).then((r) => { if (r.ok) setIssued(r.data.items ?? []); });
    }, 250);
    return () => clearTimeout(t);
  }, [tab, hq, canView]);

  async function search(v: string) {
    setQ(v);
    if (v.trim().length < 2) { setFound([]); return; }
    const r = await api<{ items?: Stu[] }>(`/api/students?q=${encodeURIComponent(v.trim())}&pageSize=8`);
    if (r.ok) setFound(r.data.items ?? []);
  }
  const body = () => ({ kind, studentIds: picked.map((p) => p.id), studentId: picked[0]?.id, parentId, groupId, params });
  const canRun = holder === 'student' ? picked.length > 0 : holder === 'parent' ? !!parentId : holder === 'group' ? !!groupId : true;
  const winFor = (p?: Paper) => PAPER_WINDOW[p ?? info?.options.paper ?? 'A4'];

  async function preview() {
    setBusy(true);
    const r = await api<{ html?: string }>('/api/documents/preview', 'POST', body());
    setBusy(false);
    if (r.ok) { setPreviewHtml(r.data.html ?? ''); setErr(''); } else flash(false, r.data.error ?? 'Xatolik');
  }
  async function issueAndPrint() {
    setBusy(true);
    const r = await api<{ documents?: Built[] }>('/api/documents/issue', 'POST', body());
    setBusy(false);
    if (!r.ok) return flash(false, r.data.error ?? 'Xatolik');
    const docs = r.data.documents ?? [];
    flash(true, docs.some((d) => d.number) ? `Berildi: ${docs.map((d) => d.number).join(', ')}` : 'Karta tayyor');
    for (const d of docs) await printHtml(d.html, winFor());
    setPicked([]); setPreviewHtml('');
  }
  async function reprint(id: string) {
    const r = await api<{ document?: Built }>(`/api/documents/issued/${id}`);
    if (!r.ok || !r.data.document) return flash(false, r.data.error ?? 'Xatolik');
    const k = kinds.find((x) => x.label === issued.find((i) => i.id === id)?.kindLabel);
    await printHtml(r.data.document.html, winFor(k?.options.paper));
    flash(true, 'Qayta chop etildi');
    setIssued((l) => l.map((x) => (x.id === id ? { ...x, printCount: x.printCount + 1 } : x)));
  }
  async function saveTemplate(reset = false) {
    setBusy(true);
    const r = await api('/api/documents/templates', 'PUT', reset ? { kind, reset: true } : { kind, title: tTitle, body: tBody, options: tOpts });
    setBusy(false);
    flash(r.ok, r.ok ? (reset ? 'Standartga qaytarildi' : 'Shablon saqlandi') : (r.data.error ?? 'Xatolik'));
    if (r.ok) await loadKinds();
  }

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'create', label: 'Yaratish', show: canIssue || canGroups },
    { id: 'templates', label: 'Shablonlar', show: true },
    { id: 'history', label: 'Tarix', show: canView },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Hujjatlar" description="Sertifikat, diplom, kartalar, oferta va davomat varag'i" icon={<FileText className="w-5 h-5" />} />
      <div role="tablist" className="flex gap-1 border-b border-border">
        {tabs.filter((t) => t.show).map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm ${tab === t.id ? 'border-b-2 border-primary font-medium' : 'text-muted'}`}>{t.label}</button>)}
      </div>
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-ink">{msg}</p>}

      {(tab === 'create' || tab === 'templates') && (
        <select aria-label="Hujjat turi" className={inputClass} value={kind} onChange={(e) => { setKind(e.target.value as DocKind); setPicked([]); setParams({}); }}>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </select>
      )}

      {tab === 'create' && info && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="space-y-3 p-4">
            <p className="text-sm text-muted">Qog&apos;oz: <b>{PAPER_LABELS[info.options.paper]}</b> (Shablonlar bo&apos;limida o&apos;zgartiriladi)</p>
            {holder === 'student' && (
              <>
                <input aria-label="O'quvchi qidirish" className={inputClass} placeholder="O'quvchi ismi yoki ID (kamida 2 belgi)" value={q} onChange={(e) => void search(e.target.value)} />
                {found.length > 0 && <ul className="rounded-lg border border-border text-sm">{found.filter((f) => !picked.some((p) => p.id === f.id)).map((f) => <li key={f.id}><button className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => { setPicked([...picked, f]); setQ(''); setFound([]); }}>{f.fullName} <span className="text-xs text-muted">{f.studentCode}</span></button></li>)}</ul>}
                <div className="flex flex-wrap gap-1" data-testid="doc-picked">{picked.map((p) => <span key={p.id} className="rounded-full bg-surface-2 px-3 py-1 text-sm">{p.fullName} <button aria-label="Olib tashlash" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>×</button></span>)}</div>
              </>
            )}
            {holder === 'parent' && (
              <select aria-label="Ota-ona" className={inputClass} value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value="">Ota-onani tanlang</option>
                {parents.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.phone ? ` · ${p.phone}` : ''}</option>)}
              </select>
            )}
            {holder === 'group' && (
              <select aria-label="Guruh" className={inputClass} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">Guruhni tanlang</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            )}
            {info.fields.map((f) => <input key={f.key} aria-label={f.label} className={inputClass} placeholder={f.label} value={params[f.key] ?? ''} onChange={(e) => setParams({ ...params, [f.key]: e.target.value })} />)}
            {kind === 'PARENT_LOGIN_CARD' && <p className="text-xs text-muted">Chop etilganda ota-onaga yangi parol beriladi (eskisi bekor bo&apos;ladi) va faqat shu kartada ko&apos;rinadi.</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" loading={busy} disabled={!canRun} onClick={() => void preview()}>Ko&apos;rish</Button>
              {canIssue || (holder === 'group' && canGroups) ? <Button loading={busy} disabled={!canRun} icon={<Printer className="h-4 w-4" />} onClick={() => void issueAndPrint()}>Chop etish / PDF</Button> : null}
            </div>
            <p className="text-xs text-muted">PDF uchun chop etish oynasida «PDF sifatida saqlash» ni tanlang.</p>
          </Card>
          <Card className="p-2">
            {previewHtml ? <iframe title="Ko'rinish" data-testid="doc-preview" sandbox="" srcDoc={previewHtml} className="h-[28rem] w-full rounded-lg border border-border bg-white" /> : <EmptyState title="Ko'rinish yo'q" description="«Ko'rish» ni bosing — namuna (raqamsiz) chiqadi." />}
          </Card>
          <Card className="space-y-2 p-4 lg:col-span-2">
            <h2 className="font-semibold">Chek qog&apos;ozi (shu kompyuter)</h2>
            <select aria-label="Chek qog'ozi" className={`${inputClass} w-56`} value={receiptPaper} onChange={(e) => { const v = e.target.value as '58' | '80' | 'A5' | 'A4'; setReceiptPaperState(v); setReceiptPaper(v); flash(true, "Chek o'lchami saqlandi"); }}>
              {(['58', '80', 'A5', 'A4'] as const).map((p) => <option key={p} value={p}>{PAPER_LABELS[p]}</option>)}
            </select>
            <p className="text-xs text-muted">To&apos;lov va qaytarish cheklari shu o&apos;lchamda chop etiladi (termoprinter: 58 yoki 80 mm).</p>
          </Card>
        </div>
      )}

      {tab === 'templates' && info && tOpts && (
        <Card className="space-y-3 p-4">
          {!info.editable && <p className="text-sm text-muted">Bu hujjatning matni qat&apos;iy (kartalar/davomat jadvali); sarlavha va ko&apos;rinishini sozlash mumkin.</p>}
          <input aria-label="Sarlavha" className={inputClass} disabled={!canAdmin} value={tTitle} onChange={(e) => setTTitle(e.target.value)} />
          {info.editable && (
            <>
              <textarea aria-label="Matn" rows={10} className={inputClass} disabled={!canAdmin} value={tBody} onChange={(e) => setTBody(e.target.value)} />
              <div className="flex flex-wrap gap-1">
                {info.placeholders.map((p) => <button key={p} type="button" disabled={!canAdmin} className="rounded bg-surface-2 px-2 py-0.5 font-mono text-xs" onClick={() => setTBody(`${tBody}{{${p}}}`)}>{`{{${p}}}`}</button>)}
              </div>
            </>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <select aria-label="Qog'oz o'lchami" className={inputClass} disabled={!canAdmin} value={tOpts.paper} onChange={(e) => setTOpts({ ...tOpts, paper: e.target.value as Paper })}>{info.papers.map((p) => <option key={p} value={p}>{PAPER_LABELS[p]}</option>)}</select>
            <label className="flex items-center gap-2 text-sm">Rang <input aria-label="Rang" type="color" disabled={!canAdmin} value={tOpts.accent} onChange={(e) => setTOpts({ ...tOpts, accent: e.target.value })} /></label>
            <input aria-label="Pastki yozuv" className={inputClass} disabled={!canAdmin} placeholder="Pastki yozuv" value={tOpts.footer ?? ''} onChange={(e) => setTOpts({ ...tOpts, footer: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" disabled={!canAdmin} checked={tOpts.showLogo} onChange={(e) => setTOpts({ ...tOpts, showLogo: e.target.checked })} /> Logo</label>
            <label className="flex items-center gap-2"><input type="checkbox" disabled={!canAdmin || !(info.kind !== 'PARENT_LOGIN_CARD' && info.kind !== 'ATTENDANCE_SHEET')} checked={tOpts.showQr} onChange={(e) => setTOpts({ ...tOpts, showQr: e.target.checked })} /> QR (tekshiruv)</label>
          </div>
          {canAdmin && (
            <div className="flex flex-wrap gap-2">
              <Button loading={busy} onClick={() => void saveTemplate()}>Saqlash</Button>
              {info.custom && <Button variant="ghost" onClick={() => void saveTemplate(true)}>Standartga qaytarish</Button>}
            </div>
          )}
          {canAdmin && (
            <div className="space-y-2 border-t border-border pt-3">
              <h2 className="font-semibold">Markaz logosi va direktor</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="cursor-pointer rounded-lg border border-border px-3 py-1.5">Logo yuklash
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    const fd = new FormData(); fd.append('file', f);
                    void fetch('/api/documents/logo', { method: 'POST', body: fd }).then(async (res) => { const j = (await res.json().catch(() => ({}))) as { error?: string }; flash(res.ok, res.ok ? 'Logo yuklandi' : (j.error ?? 'Xatolik')); await loadKinds(); });
                  }} />
                </label>
                {hasLogo && <>{/* eslint-disable-next-line @next/next/no-img-element -- dynamic tenant logo */}
                <img src="/api/documents/logo" alt="Logo" className="h-10" /><Button size="sm" variant="ghost" onClick={() => void fetch('/api/documents/logo', { method: 'DELETE' }).then(() => loadKinds())}>O&apos;chirish</Button></>}
                <input aria-label="Direktor" className={`${inputClass} w-64`} placeholder="Direktor F.I.Sh." value={director} onChange={(e) => setDirector(e.target.value)} />
                <Button size="sm" onClick={() => void api('/api/documents/settings', 'PUT', { directorName: director }).then((r) => flash(r.ok, r.ok ? 'Saqlandi' : (r.data.error ?? 'Xatolik')))}>Saqlash</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && canView && (
        <div className="space-y-3">
          <input aria-label="Hujjat qidirish" className={inputClass} placeholder="Raqam yoki ism bo'yicha qidirish" value={hq} onChange={(e) => setHq(e.target.value)} />
          {issued.length === 0 ? <EmptyState title="Hujjat yo'q" description="Berilgan hujjatlar shu yerda ko'rinadi." /> : (
            <Card className="p-2">
              <ul className="divide-y divide-border text-sm" data-testid="doc-history">
                {issued.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-2 py-2">
                    <span><span className="font-mono">{i.number}</span> — {i.kindLabel} — {i.holderName}{i.revokedAt && <span className="ml-2 rounded bg-danger-soft px-2 py-0.5 text-xs text-danger-ink">Bekor qilingan</span>}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted">{i.createdAt.slice(0, 10)} · {i.printCount} marta</span>
                      {!i.revokedAt && <Button size="sm" variant="ghost" onClick={() => void reprint(i.id)}>Qayta chop etish</Button>}
                      {canAdmin && <Button size="sm" variant="ghost" onClick={() => void api(`/api/documents/issued/${i.id}`, 'PATCH', { revoked: !i.revokedAt }).then((r) => { flash(r.ok, r.ok ? (i.revokedAt ? 'Tiklandi' : 'Bekor qilindi') : (r.data.error ?? 'Xatolik')); setIssued((l) => l.map((x) => (x.id === i.id ? { ...x, revokedAt: i.revokedAt ? null : new Date().toISOString() } : x))); })}>{i.revokedAt ? 'Tiklash' : 'Bekor qilish'}</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
