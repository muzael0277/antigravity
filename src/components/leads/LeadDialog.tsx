'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Archive, ArchiveRestore, Ban, Check, Edit3, GraduationCap, MessageSquarePlus, PhoneCall, Plus, Save, UserCheck } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, inputClass } from '@/components/ui/Field';
import { Badge, type Tone } from '@/components/ui/Badge';
import { TRIAL_STATUS_LABELS, type TrialStatus } from '@/lib/trial-core';
import { TrialCancelModal, TrialFormModal, TrialResultModal } from '@/components/trials/TrialModals';
import { fmtTashkentDateTime, type TrialGroupOption, type TrialItem, type TrialPersonOption } from '@/components/trials/types';
import { fmtDateTime, toLocalInput, type Activity, type LeadRow, type Meta, type Perms } from './types';

const TYPE_LABEL: Record<string, string> = {
  CREATED: 'Yaratildi',
  STAGE: 'Bosqich',
  NOTE: 'Izoh',
  CALL: "Qo'ng'iroq",
  FOLLOWUP: 'Eslatma',
  ASSIGN: "Mas'ul",
  TAGS: 'Teglar',
  ARCHIVE: 'Arxiv',
  RESTORE: 'Tiklandi',
  TRIAL: 'Sinov darsi',
  TRIAL_RESULT: 'Sinov natijasi',
  CONVERT: "O'quvchi",
  DUPLICATE: 'Takroriy so\'rov',
  EDIT: "O'zgartirildi",
};

const TRIAL_TONE: Record<string, Tone> = {
  SCHEDULED: 'info',
  ATTENDED: 'success',
  ABSENT: 'danger',
  CANCELLED: 'neutral',
};

interface Detail {
  lead: LeadRow;
  lostReason: string | null;
  trials?: TrialItem[];
  groups?: TrialGroupOption[];
  teachers?: TrialPersonOption[];
  activities: Activity[];
}

/** Lid kartasi: tahrirlash, bosqich, mas'ul, teglar, eslatma, sinov darsi, tarix, o'quvchiga aylantirish, arxiv */
export default function LeadDialog({
  leadId,
  meta,
  perms,
  onClose,
  onChanged,
}: {
  leadId: string;
  meta: Meta;
  perms: Perms;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState<'NOTE' | 'CALL'>('NOTE');
  const [creds, setCreds] = useState<{ studentCode: string | null; password: string } | null>(null);
  const [showAddTrial, setShowAddTrial] = useState(false);
  const [editTrial, setEditTrial] = useState<TrialItem | null>(null);
  const [resultTrial, setResultTrial] = useState<TrialItem | null>(null);
  const [cancelTrialItem, setCancelTrialItem] = useState<TrialItem | null>(null);

  function applyDetail(d: Detail) {
    setDetail(d);
    const l = d.lead;
    setForm({
      fullName: l.fullName,
      phone: l.phone,
      courseName: l.courseName ?? '',
      preferredTime: l.preferredTime ?? '',
      notes: l.notes ?? '',
      stageId: l.stageId ?? '',
      sourceId: l.sourceId ?? '',
      responsibleId: l.responsibleId ?? '',
      tags: l.tags.join(', '),
      followUpAt: toLocalInput(l.followUpAt),
      followUpNote: l.followUpNote ?? '',
      trialAt: toLocalInput(l.trialAt),
      lostReasonId: l.lostReasonId ?? '',
      lostNote: l.lostNote ?? '',
    });
  }

  function reload() {
    return fetchJson<Detail & { error?: string }>(`/api/leads/${leadId}`).then(({ ok, data }) => {
      if (ok) applyDetail(data);
      else setLoadError(data.error || 'Lid topilmadi');
    });
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<Detail & { error?: string }>(`/api/leads/${leadId}`).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) applyDetail(data);
      else setLoadError(data.error || 'Lid topilmadi');
    });
    return () => {
      ignore = true;
    };
  }, [leadId]);

  const set = (k: string, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function save() {
    if (!detail || !form) return;
    setBusy('save');
    setError('');
    const l = detail.lead;
    const body: Record<string, unknown> = { id: l.id };
    if (form.fullName !== l.fullName) body.fullName = form.fullName;
    if (form.phone !== l.phone) body.phone = form.phone;
    if (form.courseName !== (l.courseName ?? '')) body.courseName = form.courseName;
    if (form.preferredTime !== (l.preferredTime ?? '')) body.preferredTime = form.preferredTime;
    if (form.notes !== (l.notes ?? '')) body.notes = form.notes;
    if (form.sourceId !== (l.sourceId ?? '')) body.sourceId = form.sourceId || null;
    if (form.responsibleId !== (l.responsibleId ?? '')) body.responsibleId = form.responsibleId || null;
    if (form.tags !== l.tags.join(', ')) body.tags = form.tags.split(',').map((t) => t.trim()).filter(Boolean);
    if (form.followUpAt !== toLocalInput(l.followUpAt)) body.followUpAt = form.followUpAt ? new Date(form.followUpAt).toISOString() : null;
    else if (form.followUpNote !== (l.followUpNote ?? '')) body.followUpNote = form.followUpNote;
    if (form.followUpAt !== toLocalInput(l.followUpAt) && form.followUpAt) body.followUpNote = form.followUpNote;
    if (form.trialAt !== toLocalInput(l.trialAt)) body.trialAt = form.trialAt ? new Date(form.trialAt).toISOString() : null;
    if (form.stageId && form.stageId !== (l.stageId ?? '')) {
      body.stageId = form.stageId;
      body.lostReasonId = form.lostReasonId || null;
      body.lostNote = form.lostNote;
    }
    const r = await sendJson('/api/leads', 'PATCH', body);
    setBusy('');
    if (!r.ok) return setError(r.error);
    await reload();
    onChanged();
  }

  async function addActivity() {
    if (!noteText.trim()) return;
    setBusy('note');
    const r = await sendJson(`/api/leads/${leadId}/activities`, 'POST', { type: noteType, text: noteText });
    setBusy('');
    if (!r.ok) return setError(r.error);
    setNoteText('');
    await reload();
    onChanged();
  }

  async function toggleArchive() {
    if (!detail) return;
    setBusy('archive');
    const r = await sendJson('/api/leads', 'PATCH', { id: leadId, archived: !detail.lead.archivedAt });
    setBusy('');
    if (!r.ok) return setError(r.error);
    await reload();
    onChanged();
  }

  async function convert() {
    setBusy('convert');
    setError('');
    const r = await sendJson<{ studentCode: string | null; password: string }>(`/api/leads/${leadId}/convert`, 'POST');
    setBusy('');
    if (!r.ok) return setError(r.error);
    setCreds({ studentCode: r.data.studentCode, password: r.data.password });
    await reload();
    onChanged();
  }

  const lead = detail?.lead;
  const targetStage = form ? meta.stages.find((s) => s.id === form.stageId) : null;
  const needsReason = !!targetStage && targetStage.baseStatus === 'LOST' && form?.stageId !== (lead?.stageId ?? '');

  return (
    <Modal open title={lead ? lead.fullName : 'Lid'} onClose={onClose} size="lg">
      {loadError ? (
        <p role="alert" className="text-sm text-danger-ink">{loadError}</p>
      ) : !lead || !form ? (
        <div className="h-40 rounded-xl skeleton-shimmer" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {lead.archivedAt && <Badge tone="warning">Arxivda</Badge>}
            {lead.convertedStudentId && <Badge tone="success">O&apos;quvchiga aylantirilgan</Badge>}
            {detail?.lostReason && <Badge tone="danger">Sabab: {detail.lostReason}</Badge>}
            <span className="text-muted">Yaratilgan: {fmtDateTime(lead.createdAt)}</span>
            {lead.lastContactAt && <span className="text-muted">Oxirgi aloqa: {fmtDateTime(lead.lastContactAt)}</span>}
          </div>

          {creds && (
            <div role="status" className="p-3 rounded-xl bg-success-soft border border-success-line text-sm text-success-ink">
              O&apos;quvchi yaratildi. Kod: <b>{creds.studentCode ?? '—'}</b>, vaqtinchalik parol: <b className="font-mono">{creds.password}</b>
              <div className="text-xs mt-1">Parol faqat hozir ko&apos;rsatiladi: o&apos;quvchiga yetkazing.</div>
            </div>
          )}
          {error && <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</p>}

          <fieldset disabled={!perms.edit || !!lead.archivedAt} className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <Field label="Ism" required>{(id) => <input id={id} className={inputClass} value={form.fullName} onChange={(e) => set('fullName', e.target.value)} />}</Field>
            <Field label="Telefon" required>{(id) => <input id={id} type="tel" className={inputClass} value={form.phone} onChange={(e) => set('phone', e.target.value)} />}</Field>
            <Field label="Qiziqqan kurs">{(id) => <input id={id} className={inputClass} value={form.courseName} onChange={(e) => set('courseName', e.target.value)} />}</Field>
            <Field label="Qulay vaqt">{(id) => <input id={id} className={inputClass} value={form.preferredTime} onChange={(e) => set('preferredTime', e.target.value)} />}</Field>
            <Field label="Bosqich">
              {(id) => (
                <select id={id} className={inputClass} value={form.stageId} onChange={(e) => set('stageId', e.target.value)}>
                  {meta.stages.filter((s) => s.isActive || s.id === lead.stageId).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Manba">
              {(id) => (
                <select id={id} className={inputClass} value={form.sourceId} onChange={(e) => set('sourceId', e.target.value)}>
                  <option value="">—</option>
                  {meta.sources.filter((s) => s.isActive || s.id === lead.sourceId).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              )}
            </Field>
            {needsReason && (
              <>
                <Field label="Rad etish sababi" required>
                  {(id) => (
                    <select id={id} className={inputClass} value={form.lostReasonId} onChange={(e) => set('lostReasonId', e.target.value)}>
                      <option value="">Tanlang…</option>
                      {meta.reasons.filter((r) => r.isActive).map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Izoh (ixtiyoriy)">{(id) => <input id={id} className={inputClass} value={form.lostNote} onChange={(e) => set('lostNote', e.target.value)} />}</Field>
              </>
            )}
            <Field label="Mas'ul menejer">
              {(id) => (
                <select id={id} className={inputClass} value={form.responsibleId} onChange={(e) => set('responsibleId', e.target.value)}>
                  <option value="">Belgilanmagan</option>
                  {meta.managers.map((m) => (
                    <option key={m.id} value={m.id}>{m.fullName}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Teglar" hint="Vergul bilan ajrating">{(id) => <input id={id} list="lead-tags" className={inputClass} value={form.tags} onChange={(e) => set('tags', e.target.value)} />}</Field>
            <Field label="Keyingi bog'lanish">{(id) => <input id={id} type="datetime-local" className={inputClass} value={form.followUpAt} onChange={(e) => set('followUpAt', e.target.value)} />}</Field>
            <Field label="Eslatma matni">{(id) => <input id={id} className={inputClass} value={form.followUpNote} onChange={(e) => set('followUpNote', e.target.value)} />}</Field>
            <Field label="Sinov darsi vaqti" hint="Bo'sh qoldirsangiz, sinov darsi bekor qilinadi">{(id) => <input id={id} type="datetime-local" className={inputClass} value={form.trialAt} onChange={(e) => set('trialAt', e.target.value)} />}</Field>
            <Field label="Izoh" className="sm:col-span-2">{(id) => <textarea id={id} rows={2} className={inputClass} value={form.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
          </fieldset>
          <datalist id="lead-tags">{meta.tags.map((t) => <option key={t} value={t} />)}</datalist>

          {(lead.utmSource || lead.utmCampaign || lead.utmMedium || lead.referrer || lead.customFields) && (
            <div className="text-xs text-fg-2 bg-surface-2 rounded-xl p-3 space-y-0.5">
              <p className="font-semibold text-fg">Marketing ma&apos;lumoti</p>
              {lead.utmSource && <p>utm_source: {lead.utmSource}</p>}
              {lead.utmMedium && <p>utm_medium: {lead.utmMedium}</p>}
              {lead.utmCampaign && <p>utm_campaign: {lead.utmCampaign}</p>}
              {lead.utmContent && <p>utm_content: {lead.utmContent}</p>}
              {lead.utmTerm && <p>utm_term: {lead.utmTerm}</p>}
              {lead.referrer && <p className="break-all">Referrer: {lead.referrer}</p>}
              {lead.customFields && Object.entries(lead.customFields).map(([k, v]) => <p key={k}>{k}: {String(v)}</p>)}
            </div>
          )}

          <div className="flex flex-wrap gap-2 justify-between">
            <div className="flex flex-wrap gap-2">
              {perms.edit && !lead.archivedAt && (
                <Button icon={<Save className="w-4 h-4" />} loading={busy === 'save'} onClick={save}>Saqlash</Button>
              )}
              {perms.edit && perms.convert && !lead.archivedAt && !lead.convertedStudentId && (
                <Button variant="success" icon={<GraduationCap className="w-4 h-4" />} loading={busy === 'convert'} onClick={convert}>
                  O&apos;quvchiga aylantirish
                </Button>
              )}
            </div>
            {perms.archive && (
              <Button variant="secondary" icon={lead.archivedAt ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />} loading={busy === 'archive'} onClick={toggleArchive}>
                {lead.archivedAt ? 'Arxivdan tiklash' : 'Arxivlash'}
              </Button>
            )}
          </div>

          <section aria-label="Sinov darslari" className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-primary-ink" aria-hidden />
                <h3 className="text-sm font-bold text-fg">Sinov darslari</h3>
                <Link href="/dashboard/trials" onClick={onClose} className="text-xs text-primary-ink hover:underline">
                  Barchasi →
                </Link>
              </div>
              {perms.edit && !lead.archivedAt && !lead.convertedStudentId && (
                <Button size="sm" variant="secondary" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setShowAddTrial(true)}>
                  Sinov darsiga yozish
                </Button>
              )}
            </div>

            {!detail?.trials || detail.trials.length === 0 ? (
              <p className="text-xs text-muted">Hozircha sinov darsiga yozilmagan.</p>
            ) : (
              <ul className="space-y-2">
                {detail.trials.map((t) => (
                  <li key={t.id} className="rounded-lg bg-surface border border-border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-fg">{fmtTashkentDateTime(t.scheduledAt)}</span>
                        <Badge tone={TRIAL_TONE[t.status] ?? 'neutral'}>
                          {TRIAL_STATUS_LABELS[t.status as TrialStatus] ?? t.status}
                        </Badge>
                        {t.group && <span className="text-fg-2">• {t.group.name}</span>}
                        {t.teacher && <span className="text-muted">({t.teacher.fullName})</span>}
                      </div>
                      {t.resultNote && <p className="text-fg-2 break-words">{t.resultNote}</p>}
                    </div>
                    {perms.edit && !lead.archivedAt && t.status !== 'CANCELLED' && (
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="secondary" icon={<Check className="w-3 h-3" />} onClick={() => setResultTrial(t)}>
                          Natija
                        </Button>
                        <Button size="sm" variant="ghost" aria-label="Sinovni tahrirlash" icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => setEditTrial(t)} />
                        {t.status === 'SCHEDULED' && !lead.convertedStudentId && (
                          <Button size="sm" variant="ghost" aria-label="Sinovni bekor qilish" icon={<Ban className="w-3.5 h-3.5 text-muted" />} onClick={() => setCancelTrialItem(t)} />
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Tarix" className="space-y-3">
            <h3 className="text-sm font-bold text-fg">Tarix</h3>
            {perms.edit && !lead.archivedAt && (
              <div className="flex flex-col sm:flex-row gap-2">
                <select aria-label="Yozuv turi" className={`${inputClass} sm:w-40`} value={noteType} onChange={(e) => setNoteType(e.target.value as 'NOTE' | 'CALL')}>
                  <option value="NOTE">Izoh</option>
                  <option value="CALL">Qo&apos;ng&apos;iroq</option>
                </select>
                <input aria-label="Yozuv matni" className={inputClass} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Nima bo'ldi?" />
                <Button variant="secondary" icon={noteType === 'CALL' ? <PhoneCall className="w-4 h-4" /> : <MessageSquarePlus className="w-4 h-4" />} loading={busy === 'note'} onClick={addActivity}>
                  Qo&apos;shish
                </Button>
              </div>
            )}
            <ol className="space-y-2">
              {detail?.activities.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <span className="shrink-0 w-28 text-xs text-muted pt-0.5">{fmtDateTime(a.createdAt)}</span>
                  <div className="min-w-0">
                    <Badge>{TYPE_LABEL[a.type] ?? a.type}</Badge>{' '}
                    <span className="text-fg-2 break-words">{a.text}</span>
                    {a.actorName && <span className="text-xs text-muted"> — {a.actorName}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {showAddTrial && (
            <TrialFormModal
              mode="create"
              fixedLead={{ id: lead.id, fullName: lead.fullName, phone: lead.phone, courseName: lead.courseName, responsibleId: lead.responsibleId }}
              groups={detail?.groups ?? []}
              teachers={detail?.teachers ?? []}
              managers={meta.managers}
              isAdmin={perms.settings}
              onClose={() => setShowAddTrial(false)}
              onSaved={() => {
                setShowAddTrial(false);
                void reload();
                onChanged();
              }}
            />
          )}
          {editTrial && (
            <TrialFormModal
              mode="edit"
              trial={editTrial}
              groups={detail?.groups ?? []}
              teachers={detail?.teachers ?? []}
              managers={meta.managers}
              isAdmin={perms.settings}
              onClose={() => setEditTrial(null)}
              onSaved={() => {
                setEditTrial(null);
                void reload();
                onChanged();
              }}
            />
          )}
          {resultTrial && (
            <TrialResultModal
              trial={resultTrial}
              onClose={() => setResultTrial(null)}
              onSaved={() => {
                setResultTrial(null);
                void reload();
                onChanged();
              }}
            />
          )}
          {cancelTrialItem && (
            <TrialCancelModal
              trial={cancelTrialItem}
              onClose={() => setCancelTrialItem(null)}
              onSaved={() => {
                setCancelTrialItem(null);
                void reload();
                onChanged();
              }}
            />
          )}
        </div>
      )}
    </Modal>
  );
}
