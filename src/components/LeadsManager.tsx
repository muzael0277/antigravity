'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlarmClock, Archive, BarChart3, Megaphone, Phone, Plus, Search, Settings2, User as UserIcon } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ExcelTools from '@/components/ExcelTools';
import { PageTitle } from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Field, inputClass } from '@/components/ui/Field';
import EmptyState from '@/components/ui/EmptyState';
import LeadDialog from '@/components/leads/LeadDialog';
import LeadStatsDialog from '@/components/leads/LeadStatsDialog';
import LeadSettingsDialog from '@/components/leads/LeadSettingsDialog';
import { STAGE_BORDER, fmtDateTime, type LeadRow, type Meta, type Perms } from '@/components/leads/types';

interface ListResponse extends Meta {
  leads: LeadRow[];
  archivedCount: number;
  permissions: Perms;
}

const NO_PERMS: Perms = { create: false, edit: false, archive: false, convert: false, settings: false };

export default function LeadsManager({ initialLeadId = null }: { initialLeadId?: string | null }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(0); // yuklangan vaqt: eslatma muddati shu vaqtga nisbatan
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [fSource, setFSource] = useState('');
  const [fResp, setFResp] = useState('');
  const [fTag, setFTag] = useState('');
  const [fDue, setFDue] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialLeadId);
  const [showCreate, setShowCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [lostFor, setLostFor] = useState<{ leadId: string; stageId: string } | null>(null);

  const load = useCallback(() => {
    return fetchJson<ListResponse>(`/api/leads${archived ? '?archived=1' : ''}`).then(({ ok, data: d }) => {
      if (ok) setData(d);
      else setError('Lidlarni yuklab bo\'lmadi');
      setNow(Date.now());
      setLoading(false);
    });
  }, [archived]);

  useEffect(() => {
    let ignore = false;
    fetchJson<ListResponse>(`/api/leads${archived ? '?archived=1' : ''}`).then(({ ok, data: d }) => {
      if (ignore) return;
      if (ok) setData(d);
      else setError("Lidlarni yuklab bo'lmadi");
      setNow(Date.now());
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [archived]);

  const perms = data?.permissions ?? NO_PERMS;
  const stages = useMemo(() => (data?.stages ?? []).filter((s) => s.isActive).sort((a, b) => a.position - b.position), [data]);
  const managerName = useMemo(() => new Map((data?.managers ?? []).map((m) => [m.id, m.fullName])), [data]);
  const sourceName = useMemo(() => new Map((data?.sources ?? []).map((s) => [s.id, s.name])), [data]);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    return (data?.leads ?? []).filter((l) => {
      if (q && ![l.fullName, l.phone, l.courseName, l.notes, ...l.tags].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))) return false;
      if (fSource && l.sourceId !== fSource) return false;
      if (fResp && (fResp === 'none' ? l.responsibleId : l.responsibleId !== fResp)) return false;
      if (fTag && !l.tags.includes(fTag)) return false;
      if (fDue && !(l.followUpAt && new Date(l.followUpAt).getTime() <= now)) return false;
      return true;
    });
  }, [data, q, fSource, fResp, fTag, fDue, now]);

  const dueCount = (data?.leads ?? []).filter((l) => l.followUpAt && new Date(l.followUpAt).getTime() <= now).length;
  const topSources = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of data?.leads ?? []) {
      const n = (l.sourceId && sourceName.get(l.sourceId)) || 'Boshqa';
      m.set(n, (m.get(n) ?? 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [data, sourceName]);

  async function moveLead(leadId: string, stageId: string, extra?: { lostReasonId?: string; lostNote?: string }) {
    if (!data) return;
    const stage = data.stages.find((s) => s.id === stageId);
    const lead = data.leads.find((l) => l.id === leadId);
    if (!stage || !lead || lead.stageId === stageId) return;
    setError('');
    const prev = data;
    setData({ ...data, leads: data.leads.map((l) => (l.id === leadId ? { ...l, stageId, status: stage.baseStatus } : l)) });
    const r = await sendJson('/api/leads', 'PATCH', { id: leadId, stageId, ...extra });
    if (!r.ok) {
      setData(prev);
      setError(r.error);
    } else load();
  }

  function dropOn(stageId: string) {
    const id = dragId;
    setDragId(null);
    setOverStage(null);
    if (!id || !data) return;
    const stage = data.stages.find((s) => s.id === stageId);
    if (!stage) return;
    if (stage.baseStatus === 'LOST') setLostFor({ leadId: id, stageId });
    else void moveLead(id, stageId);
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageTitle icon={<Megaphone />} title="Lidlar va Savdo voronkasi" description="Murojaatlarni bosqichma-bosqich boshqaring: kartani sudrab bosqichga tashlang." />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<BarChart3 className="w-4 h-4" />} onClick={() => setShowStats(true)}>Hisobot</Button>
          {perms.settings && <Button variant="secondary" icon={<Settings2 className="w-4 h-4" />} onClick={() => setShowSettings(true)}>Sozlamalar</Button>}
          {perms.create && <Button icon={<Plus className="w-4 h-4" />} onClick={() => setShowCreate(true)}>Yangi lid</Button>}
        </div>
      </div>

      <ExcelTools
        exports={[{ label: 'Lidlar (.xlsx)', href: '/api/excel/export?type=leads' }]}
        imports={perms.create || perms.edit ? [{ value: 'leads', label: 'Lidlar', templateHref: '/api/excel/export?type=template&target=leads' }] : []}
        onImported={() => void load()}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Jami lidlar" value={data?.leads.length ?? 0} />
        <StatCard label="Muddati o'tgan eslatma" value={dueCount} />
        {topSources.map(([n, c]) => (
          <StatCard key={n} label={n} value={c} />
        ))}
      </div>

      <div className="flex flex-col lg:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ism, telefon, kurs, izoh yoki teg bo'yicha qidirish..." aria-label="Lidlarni qidirish" className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
        </div>
        <select aria-label="Manba bo'yicha" className={`${inputClass} lg:w-40`} value={fSource} onChange={(e) => setFSource(e.target.value)}>
          <option value="">Barcha manbalar</option>
          {(data?.sources ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select aria-label="Mas'ul bo'yicha" className={`${inputClass} lg:w-44`} value={fResp} onChange={(e) => setFResp(e.target.value)}>
          <option value="">Barcha mas&apos;ullar</option>
          <option value="none">Mas&apos;ulsiz</option>
          {(data?.managers ?? []).map((m) => <option key={m.id} value={m.id}>{m.fullName}</option>)}
        </select>
        <select aria-label="Teg bo'yicha" className={`${inputClass} lg:w-36`} value={fTag} onChange={(e) => setFTag(e.target.value)}>
          <option value="">Barcha teglar</option>
          {(data?.tags ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <Button variant={fDue ? 'primary' : 'secondary'} icon={<AlarmClock className="w-4 h-4" />} onClick={() => setFDue((v) => !v)} aria-pressed={fDue}>Eslatmalar</Button>
        <Button variant={archived ? 'primary' : 'secondary'} icon={<Archive className="w-4 h-4" />} onClick={() => { setLoading(true); setArchived((v) => !v); }} aria-pressed={archived}>
          Arxiv{data && !archived ? ` (${data.archivedCount})` : ''}
        </Button>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</div>}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-56 rounded-2xl skeleton-shimmer" />)}
        </div>
      ) : archived ? (
        visible.length === 0 ? (
          <EmptyState title="Arxiv bo'sh" />
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visible.map((l) => (
              <li key={l.id}>
                <LeadCard lead={l} now={now} sourceName={sourceName} managerName={managerName} onOpen={() => setOpenId(l.id)} />
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="grid grid-flow-col auto-cols-[minmax(15rem,1fr)] gap-4 relative overflow-x-auto pb-2 relative">
          {stages.map((stage) => {
            const stageLeads = visible.filter((l) => l.stageId === stage.id);
            return (
              <section
                key={stage.id}
                aria-label={stage.name}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverStage(stage.id); } }}
                onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                onDrop={(e) => { e.preventDefault(); dropOn(stage.id); }}
                className={`bg-surface-3/70 rounded-2xl p-3 border border-border border-t-4 ${STAGE_BORDER[stage.color] ?? 'border-t-muted'} space-y-3 ${overStage === stage.id ? 'ring-2 ring-primary/40' : ''}`}
              >
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold text-fg uppercase tracking-wide">{stage.name}</h3>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-surface text-fg-2">{stageLeads.length}</span>
                </div>
                <div className="space-y-2.5">
                  {stageLeads.length === 0 ? (
                    <p className="text-xs text-muted text-center py-6">Bo&apos;sh</p>
                  ) : (
                    stageLeads.map((lead) => (
                      <LeadCard
                        key={lead.id}
                        lead={lead}
                        now={now}
                        sourceName={sourceName}
                        managerName={managerName}
                        onOpen={() => setOpenId(lead.id)}
                        draggable={perms.edit}
                        onDragStart={() => setDragId(lead.id)}
                        onDragEnd={() => { setDragId(null); setOverStage(null); }}
                        stageSelect={perms.edit ? (
                          <select
                            value={lead.stageId ?? ''}
                            aria-label={`${lead.fullName}: bosqichni o'zgartirish`}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const st = data?.stages.find((s) => s.id === e.target.value);
                              if (!st) return;
                              if (st.baseStatus === 'LOST') setLostFor({ leadId: lead.id, stageId: st.id });
                              else void moveLead(lead.id, st.id);
                            }}
                            className="w-full px-2 py-1.5 rounded-lg border border-border text-xs bg-surface-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                          >
                            {stages.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                          </select>
                        ) : null}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {openId && data && (
        <LeadDialog key={openId} leadId={openId} meta={data} perms={perms} onClose={() => setOpenId(null)} onChanged={() => void load()} />
      )}
      {showCreate && data && <CreateDialog meta={data} onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); void load(); }} />}
      {showStats && <LeadStatsDialog onClose={() => setShowStats(false)} />}
      {showSettings && data && <LeadSettingsDialog meta={data} onClose={() => setShowSettings(false)} onChanged={() => void load()} />}
      {lostFor && data && (
        <LostDialog
          meta={data}
          onClose={() => setLostFor(null)}
          onConfirm={(reasonId, note) => {
            const t = lostFor;
            setLostFor(null);
            void moveLead(t.leadId, t.stageId, { lostReasonId: reasonId || undefined, lostNote: note || undefined });
          }}
        />
      )}
    </div>
  );
}

function LeadCard({
  lead,
  now,
  sourceName,
  managerName,
  onOpen,
  draggable,
  onDragStart,
  onDragEnd,
  stageSelect,
}: {
  lead: LeadRow;
  now: number;
  sourceName: Map<string, string>;
  managerName: Map<string, string>;
  onOpen: () => void;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  stageSelect?: React.ReactNode;
}) {
  const overdue = !!lead.followUpAt && new Date(lead.followUpAt).getTime() <= now;
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', lead.id); e.dataTransfer.effectAllowed = 'move'; onDragStart?.(); }}
      onDragEnd={onDragEnd}
      className={`bg-surface p-3.5 rounded-xl border border-border shadow-xs space-y-2 ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="font-bold text-sm text-fg break-words min-w-0 text-left hover:text-primary-ink cursor-pointer">
          {lead.fullName}
        </button>
        <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary-soft text-primary-ink">
          {(lead.sourceId && sourceName.get(lead.sourceId)) || 'Boshqa'}
        </span>
      </div>
      <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} className="text-xs text-fg-2 hover:text-primary-ink flex items-center gap-1 w-fit">
        <Phone className="w-3 h-3 text-muted" />
        {lead.phone}
      </a>
      {lead.courseName && <p className="text-xs text-primary-ink font-medium">{lead.courseName}</p>}
      {lead.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {lead.tags.map((t) => <Badge key={t}>{t}</Badge>)}
        </div>
      )}
      {lead.followUpAt && (
        <p className={`text-[11px] flex items-center gap-1 ${overdue ? 'text-danger-ink font-semibold' : 'text-muted'}`}>
          <AlarmClock className="w-3 h-3" /> {fmtDateTime(lead.followUpAt)}
        </p>
      )}
      {lead.trialAt && <p className="text-[11px] text-info-ink">Sinov: {fmtDateTime(lead.trialAt)}</p>}
      {lead.responsibleId && (
        <p className="text-[11px] text-muted flex items-center gap-1"><UserIcon className="w-3 h-3" /> {managerName.get(lead.responsibleId) ?? '—'}</p>
      )}
      {stageSelect}
    </div>
  );
}

function CreateDialog({ meta, onClose, onCreated }: { meta: Meta; onClose: () => void; onCreated: () => void }) {
  const [v, setV] = useState({ fullName: '', phone: '', courseName: '', sourceId: meta.sources.find((s) => s.isActive)?.id ?? '', responsibleId: '', tags: '', notes: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, val: string) => setV((s) => ({ ...s, [k]: val }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await sendJson('/api/leads', 'POST', {
      ...v,
      sourceId: v.sourceId || null,
      responsibleId: v.responsibleId || null,
      tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onCreated();
  }
  return (
    <Modal open title="Yangi murojaat (lid)" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        <Field label="Mijoz ismi" required>{(id) => <input id={id} required className={inputClass} value={v.fullName} onChange={(e) => set('fullName', e.target.value)} />}</Field>
        <Field label="Telefon" required>{(id) => <input id={id} type="tel" required placeholder="+998..." className={inputClass} value={v.phone} onChange={(e) => set('phone', e.target.value)} />}</Field>
        <Field label="Qiziqqan kurs">{(id) => <input id={id} className={inputClass} value={v.courseName} onChange={(e) => set('courseName', e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Manba">{(id) => <select id={id} className={inputClass} value={v.sourceId} onChange={(e) => set('sourceId', e.target.value)}>{meta.sources.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
          <Field label="Mas'ul">{(id) => <select id={id} className={inputClass} value={v.responsibleId} onChange={(e) => set('responsibleId', e.target.value)}><option value="">Belgilanmagan</option>{meta.managers.map((m) => <option key={m.id} value={m.id}>{m.fullName}</option>)}</select>}</Field>
        </div>
        <Field label="Teglar" hint="Vergul bilan ajrating">{(id) => <input id={id} className={inputClass} value={v.tags} onChange={(e) => set('tags', e.target.value)} />}</Field>
        <Field label="Izoh">{(id) => <textarea id={id} rows={2} className={inputClass} value={v.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" loading={busy}>Saqlash</Button>
        </div>
      </form>
    </Modal>
  );
}

function LostDialog({ meta, onClose, onConfirm }: { meta: Meta; onClose: () => void; onConfirm: (reasonId: string, note: string) => void }) {
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  return (
    <Modal open title="Rad etish sababi" onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (reasonId || note.trim()) onConfirm(reasonId, note.trim());
        }}
      >
        <Field label="Sabab" required>
          {(id) => (
            <select id={id} className={inputClass} value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              <option value="">Tanlang…</option>
              {meta.reasons.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="Izoh (ixtiyoriy)">{(id) => <input id={id} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" variant="danger" disabled={!reasonId && !note.trim()}>Rad etish</Button>
        </div>
      </form>
    </Modal>
  );
}
