'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calculator,
  FileText,
  History,
  Loader2,
  MessagesSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import SmsTextEditor, { SAMPLE_VARS } from '@/components/SmsTextEditor';
import {
  AUDIENCE_LABELS,
  AUDIENCE_TYPES,
  EVENT_LABELS,
  STATUS_LABELS,
  type AudienceType,
  type MessageEvent,
  type TemplateVars,
} from '@/lib/sms-core';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';

type Tab = 'send' | 'templates' | 'auto' | 'history';
type Msg = { kind: 'ok' | 'error'; text: string } | null;

interface Template {
  id: string;
  name: string;
  text: string;
}
interface GroupOpt {
  id: string;
  name: string;
  isActive: boolean;
  students: number;
}
interface Options {
  groups: GroupOpt[];
  courses: { id: string; name: string }[];
  templates: Template[];
  smsMode: 'DRY_RUN' | 'LIVE';
  telegramConnected: boolean;
}

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 bg-surface';
const btnPrimary =
  'px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer';
const btnGhost =
  'px-4 py-2.5 rounded-xl border border-border text-sm font-medium text-fg-2 hover:bg-surface-2 inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer';
const card = 'bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm';

function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <div
      role={msg.kind === 'error' ? 'alert' : 'status'}
      className={`p-3 rounded-xl text-sm border ${
        msg.kind === 'ok' ? 'bg-success-soft border-success-line text-success-ink' : 'bg-danger-soft border-danger-line text-danger-ink'
      }`}
    >
      {msg.text}
    </div>
  );
}

function Check({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`inline-flex items-center gap-2 text-sm ${disabled ? 'text-muted' : 'text-fg-2 cursor-pointer'}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-primary"
      />
      {label}
    </label>
  );
}

const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: 'Yangi',
  CONTACTED: "Bog'lanildi",
  TRIAL: 'Sinov darsi',
  ENROLLED: "O'quvchi bo'ldi",
  LOST: 'Rad etildi',
};

const STATUS_CLS: Record<string, string> = {
  PENDING: 'bg-surface-3 text-fg-2',
  SENDING: 'bg-surface-3 text-fg-2',
  SENT: 'bg-success-soft text-success-ink',
  DRY_RUN: 'bg-warning-soft text-warning-ink',
  FAILED: 'bg-danger-soft text-danger-ink',
  SKIPPED: 'bg-surface-3 text-muted',
};

// ===========================================================================
// Ommaviy yuborish
// ===========================================================================

interface Preview {
  subjects: number;
  recipients: number;
  sms: number;
  telegram: number;
  total: number;
  noContact: number;
  sample: { name: string; type: string; phone: string | null; telegram: boolean; vars: TemplateVars }[];
}

function SendTab({ options, onSent }: { options: Options; onSent: (batchId: string) => void }) {
  const [type, setType] = useState<AudienceType>('groups');
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [studentStatus, setStudentStatus] = useState<'ACTIVE' | 'INACTIVE' | 'ALL'>('ACTIVE');
  const [minDebt, setMinDebt] = useState('');
  const [leadStatuses, setLeadStatuses] = useState<string[]>(['NEW', 'CONTACTED', 'TRIAL']);
  const [toStudents, setToStudents] = useState(true);
  const [toParents, setToParents] = useState(false);
  const [sms, setSms] = useState(true);
  const [telegram, setTelegram] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [text, setText] = useState('');
  const [groupQuery, setGroupQuery] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const isLeads = type === 'leads';
  const reset = () => {
    setPreview(null);
    setMsg(null);
  };
  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const payload = () => ({
    audience: { type, groupIds, courseIds, studentStatus, minDebt: Number(minDebt) || 0, leadStatuses },
    toStudents: isLeads ? true : toStudents,
    toParents: isLeads ? false : toParents,
    sms: isLeads ? true : sms,
    telegram: isLeads ? false : telegram,
  });

  async function calculate() {
    setBusy(true);
    setMsg(null);
    const { ok, data, error } = await sendJson<Preview>('/api/messages/audience', 'POST', payload());
    setBusy(false);
    if (!ok) {
      setPreview(null);
      setMsg({ kind: 'error', text: error });
      return;
    }
    setPreview(data);
  }

  async function send(): Promise<string | void> {
    if (!preview) return 'Avval qabul qiluvchilarni hisoblang';
    const { ok, data, error } = await sendJson<{ batchId: string; count: number; smsMode: string }>(
      '/api/messages/send',
      'POST',
      { ...payload(), text, templateId: templateId || undefined, confirm: true, expectedCount: preview.total }
    );
    if (!ok) return error;
    setMsg({
      kind: 'ok',
      text:
        `${data.count} ta xabar navbatga qo'yildi.` +
        (data.smsMode === 'DRY_RUN' ? ' Sinov rejimi: SMS haqiqatda yuborilmaydi, faqat tarixga yoziladi.' : ''),
    });
    setPreview(null);
    onSent(data.batchId);
  }

  const filteredGroups = options.groups.filter((g) =>
    g.name.toLowerCase().includes(groupQuery.trim().toLowerCase())
  );
  const sampleVars = preview?.sample[0]?.vars ?? SAMPLE_VARS;
  const canSend = !!preview && preview.total > 0 && text.trim().length > 0;

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <section className={`${card} space-y-4`}>
        <h2 className="font-bold text-fg">1. Kimga</h2>
        <div className="flex flex-wrap gap-2">
          {AUDIENCE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(t);
                reset();
              }}
              className={`px-3 py-1.5 rounded-lg text-sm border cursor-pointer ${
                type === t ? 'bg-primary border-primary text-white' : 'border-border text-fg-2 hover:bg-surface-2'
              }`}
            >
              {AUDIENCE_LABELS[t]}
            </button>
          ))}
        </div>

        {type === 'groups' && (
          <div className="space-y-2">
            <input
              type="search"
              value={groupQuery}
              onChange={(e) => setGroupQuery(e.target.value)}
              placeholder="Guruh qidirish..."
              aria-label="Guruh qidirish"
              className={inputCls}
            />
            <div className="max-h-56 overflow-y-auto border border-border-subtle rounded-xl divide-y divide-border-subtle">
              {filteredGroups.length === 0 ? (
                <p className="p-3 text-sm text-muted">Guruh topilmadi</p>
              ) : (
                filteredGroups.map((g) => (
                  <label key={g.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-surface-2">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-primary"
                      checked={groupIds.includes(g.id)}
                      onChange={() => {
                        setGroupIds((l) => toggleIn(l, g.id));
                        reset();
                      }}
                    />
                    <span className="flex-1">
                      {g.name}
                      {!g.isActive && <span className="text-muted"> (arxiv)</span>}
                    </span>
                    <span className="text-xs text-muted">{g.students} ta</span>
                  </label>
                ))
              )}
            </div>
          </div>
        )}

        {type === 'courses' && (
          <div className="max-h-56 overflow-y-auto border border-border-subtle rounded-xl divide-y divide-border-subtle">
            {options.courses.length === 0 ? (
              <p className="p-3 text-sm text-muted">Kurslar yo&apos;q</p>
            ) : (
              options.courses.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-primary"
                    checked={courseIds.includes(c.id)}
                    onChange={() => {
                      setCourseIds((l) => toggleIn(l, c.id));
                      reset();
                    }}
                  />
                  {c.name}
                </label>
              ))
            )}
          </div>
        )}

        {type === 'students' && (
          <select
            value={studentStatus}
            onChange={(e) => {
              setStudentStatus(e.target.value as typeof studentStatus);
              reset();
            }}
            aria-label="O'quvchi holati"
            className={inputCls}
          >
            <option value="ACTIVE">Faol o&apos;quvchilar</option>
            <option value="INACTIVE">Faol emas (arxiv)</option>
            <option value="ALL">Hammasi</option>
          </select>
        )}

        {type === 'debtors' && (
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">Qarz shu summadan katta (so&apos;m, ixtiyoriy)</span>
            <input
              type="number"
              min={0}
              value={minDebt}
              onChange={(e) => {
                setMinDebt(e.target.value);
                reset();
              }}
              className={inputCls}
              placeholder="0"
            />
          </label>
        )}

        {type === 'leads' && (
          <div className="flex flex-wrap gap-3">
            {Object.entries(LEAD_STATUS_LABELS).map(([k, label]) => (
              <Check
                key={k}
                checked={leadStatuses.includes(k)}
                onChange={() => {
                  setLeadStatuses((l) => toggleIn(l, k));
                  reset();
                }}
                label={label}
              />
            ))}
            <p className="text-xs text-muted w-full">Lidlarga faqat SMS yuboriladi. Hech biri tanlanmasa: hammasi.</p>
          </div>
        )}

        {!isLeads && (
          <div className="space-y-2 pt-2 border-t border-border-subtle">
            <p className="text-xs font-semibold text-fg-2">Qabul qiluvchi</p>
            <div className="flex flex-wrap gap-4">
              <Check checked={toStudents} onChange={(v) => { setToStudents(v); reset(); }} label="O'quvchilarga" />
              <Check checked={toParents} onChange={(v) => { setToParents(v); reset(); }} label="Ota-onalarga" />
            </div>
            <p className="text-xs font-semibold text-fg-2 pt-1">Kanal</p>
            <div className="flex flex-wrap gap-4">
              <Check checked={sms} onChange={(v) => { setSms(v); reset(); }} label="SMS" />
              <Check
                checked={telegram}
                onChange={(v) => { setTelegram(v); reset(); }}
                label={options.telegramConnected ? 'Telegram' : 'Telegram (bot ulanmagan)'}
                disabled={!options.telegramConnected}
              />
            </div>
          </div>
        )}

        <button type="button" onClick={calculate} disabled={busy} className={btnGhost}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calculator className="w-4 h-4" />}
          Qabul qiluvchilarni hisoblash
        </button>

        {preview && (
          <div className="p-4 rounded-xl bg-surface-2 border border-border text-sm space-y-1">
            <p>
              {isLeads ? 'Lidlar' : "O'quvchilar"}: <b>{preview.subjects}</b> · qabul qiluvchilar: <b>{preview.recipients}</b>
            </p>
            <p>
              SMS: <b>{preview.sms}</b> ta{!isLeads && <> · Telegram: <b>{preview.telegram}</b> ta</>} · jami xabar:{' '}
              <b>{preview.total}</b>
            </p>
            {preview.noContact > 0 && (
              <p className="text-warning-ink">{preview.noContact} ta qabul qiluvchida telefon / Telegram yo&apos;q.</p>
            )}
          </div>
        )}
      </section>

      <section className={`${card} space-y-4`}>
        <h2 className="font-bold text-fg">2. Matn</h2>
        <select
          value={templateId}
          onChange={(e) => {
            setTemplateId(e.target.value);
            const t = options.templates.find((x) => x.id === e.target.value);
            if (t) setText(t.text);
          }}
          aria-label="Shablon"
          className={inputCls}
        >
          <option value="">— Shablonsiz (erkin matn) —</option>
          {options.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <SmsTextEditor value={text} onChange={setText} vars={sampleVars} rows={6} />
        <Notice msg={msg} />
        <button type="button" disabled={!canSend} onClick={() => setConfirmOpen(true)} className={`${btnPrimary} w-full`}>
          <Send className="w-4 h-4" />
          Yuborish{preview ? ` (${preview.total})` : ''}
        </button>
        {!preview && <p className="text-xs text-muted">Yuborishdan oldin qabul qiluvchilarni hisoblang.</p>}
        {options.smsMode === 'DRY_RUN' && (
          <p className="text-xs text-warning-ink flex items-start gap-1.5">
            <TriangleAlert className="w-4 h-4 shrink-0" />
            Sinov rejimi: SMS provayderga yuborilmaydi, faqat tarixga &quot;Sinov&quot; holatida yoziladi.
          </p>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Xabarlarni yuborish"
        confirmLabel="Ha, yuborish"
        danger={false}
        onClose={() => setConfirmOpen(false)}
        onConfirm={send}
        message={
          preview ? (
            <>
              <b className="text-fg">{preview.total}</b> ta xabar yuboriladi (SMS: {preview.sms}
              {!isLeads && <>, Telegram: {preview.telegram}</>}).
              {options.smsMode === 'LIVE' && preview.sms > 0 && (
                <span className="block mt-1">SMS uchun Eskiz hisobingizdan pul yechiladi.</span>
              )}
              <span className="block mt-2 p-2 rounded-lg bg-surface-2 text-fg-2 whitespace-pre-wrap text-xs">{text}</span>
            </>
          ) : (
            ''
          )
        }
      />
    </div>
  );
}

// ===========================================================================
// Shablonlar
// ===========================================================================

function TemplatesTab({ templates, onChange }: { templates: Template[]; onChange: () => void }) {
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<Template | null>(null);

  function open(t: Template | 'new') {
    setEditing(t);
    setName(t === 'new' ? '' : t.name);
    setText(t === 'new' ? '' : t.text);
    setError('');
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError('');
    const res =
      editing === 'new'
        ? await sendJson('/api/messages/templates', 'POST', { name, text })
        : await sendJson(`/api/messages/templates/${editing.id}`, 'PATCH', { name, text });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setEditing(null);
    onChange();
  }

  async function remove(): Promise<string | void> {
    if (!deleting) return;
    const { ok, error } = await sendJson(`/api/messages/templates/${deleting.id}`, 'DELETE');
    if (!ok) return error;
    onChange();
  }

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-fg">Shablonlar</h2>
        <button type="button" onClick={() => open('new')} className={btnPrimary}>
          <Plus className="w-4 h-4" />
          Yangi shablon
        </button>
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-muted">Hali shablon yo&apos;q.</p>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {templates.map((t) => (
            <li key={t.id} className="py-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-fg text-sm">{t.name}</p>
                <p className="text-sm text-fg-2 whitespace-pre-wrap break-words">{t.text}</p>
              </div>
              <button
                type="button"
                onClick={() => open(t)}
                aria-label="Tahrirlash"
                className="p-2 rounded-lg text-muted hover:text-primary-ink hover:bg-primary-soft cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDeleting(t)}
                aria-label="O'chirish"
                className="p-2 rounded-lg text-muted hover:text-danger-ink hover:bg-danger-soft cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!editing} title={editing === 'new' ? 'Yangi shablon' : 'Shablonni tahrirlash'} onClose={() => setEditing(null)} size="lg">
        <form onSubmit={save} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">Nomi</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={inputCls} required />
          </label>
          <SmsTextEditor value={text} onChange={setText} label="Matn" rows={5} />
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className={btnGhost}>
              Bekor qilish
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Shablonni o'chirish"
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        message={
          <>
            <b className="text-fg">{deleting?.name}</b> shabloni o&apos;chiriladi. Yuborilgan xabarlar tarixi saqlanadi.
          </>
        }
      />
    </section>
  );
}

// ===========================================================================
// Avtomatik xabarlar
// ===========================================================================

interface Rule {
  event: MessageEvent;
  label: string;
  hint: string;
  enabled: boolean;
  sendSms: boolean;
  sendTelegram: boolean;
  toStudent: boolean;
  toParent: boolean;
  studentText: string;
  parentText: string;
  daysOfMonth: string | null;
  minDebt: number | null;
  daysBefore: number | null;
}

interface PreviewPart { text: string; sms: { chars: number; parts: number; encoding: string; perPart: number }; unknown: string[] }
interface PreviewData { student: PreviewPart; parent: PreviewPart; estimate: { candidates: number; messages: number; smsParts: number } | null }
function PreviewLine({ label, p }: { label: string; p: PreviewPart }) {
  return (
    <div>
      <p className="text-xs font-semibold text-fg-2">{label} (namuna)</p>
      <p className="whitespace-pre-wrap break-words">{p.text}</p>
      <p className="text-xs text-muted">{p.sms.chars} belgi · {p.sms.parts} SMS qism ({p.sms.encoding === 'UCS2' ? 'Unicode' : 'Lotin'}, qismiga {p.sms.perPart})</p>
      {p.unknown.length > 0 && <p className="text-xs text-danger-ink">Noma&apos;lum o&apos;zgaruvchi: {p.unknown.map((u) => `{${u}}`).join(', ')}</p>}
    </div>
  );
}

function QuietHours({ canEdit }: { canEdit: boolean }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [queued, setQueued] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => {
    let ignore = false;
    fetchJson<{ from: string | null; to: string | null; queued: number }>('/api/messages/quiet').then(({ ok, data }) => {
      if (ignore || !ok) return;
      setFrom(data.from ?? ''); setTo(data.to ?? ''); setQueued(data.queued);
    });
    return () => { ignore = true; };
  }, []);
  async function save() {
    const { ok, error } = await sendJson('/api/messages/quiet', 'PUT', { from, to });
    setMsg(ok ? { kind: 'ok', text: 'Saqlandi' } : { kind: 'error', text: error });
  }
  return (
    <section className={`${card} space-y-3`} data-testid="quiet-hours">
      <h3 className="font-bold text-fg">Jim soatlar</h3>
      <p className="text-xs text-muted">Shu oraliqda avtomatik xabarlar yuborilmaydi (Toshkent vaqti), navbatda kutadi. Navbat jim soatdan keyin darhol emas: keyingi avtomatik xabar, kunlik tekshiruv (taxminan 08:00–10:00) yoki shu sahifa ochilganda yuboriladi. 3 kundan ortiq kutgan xabar yuborilmaydi. Ommaviy yuborishga ta&apos;sir qilmaydi. Bo&apos;sh = cheklov yo&apos;q.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1"><span className="text-xs font-semibold text-fg-2">Boshlanishi</span><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} disabled={!canEdit} className={inputCls} /></label>
        <label className="space-y-1"><span className="text-xs font-semibold text-fg-2">Tugashi</span><input type="time" value={to} onChange={(e) => setTo(e.target.value)} disabled={!canEdit} className={inputCls} /></label>
        {canEdit && <button type="button" onClick={save} className={btnPrimary}>Saqlash</button>}
      </div>
      {queued > 0 && <p className="text-xs text-fg-2">Navbatda kutayotgan xabarlar: {queued}</p>}
      <Notice msg={msg} />
    </section>
  );
}

function RuleCard({ initial, canEdit, telegramConnected }: { initial: Rule; canEdit: boolean; telegramConnected: boolean }) {
  const [r, setR] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const set = <K extends keyof Rule>(k: K, v: Rule[K]) => {
    setR((prev) => ({ ...prev, [k]: v }));
    setMsg(null);
  };
  const [pv, setPv] = useState<PreviewData | null>(null);
  const [pvBusy, setPvBusy] = useState(false);
  async function preview() {
    setPvBusy(true);
    const { ok, data, error } = await sendJson<PreviewData>('/api/messages/preview', 'POST', {
      event: r.event, studentText: r.studentText, parentText: r.parentText, sendSms: r.sendSms, sendTelegram: r.sendTelegram,
      toStudent: r.toStudent, toParent: r.toParent, daysOfMonth: r.daysOfMonth ?? '', minDebt: r.minDebt ?? undefined, daysBefore: r.daysBefore ?? undefined,
    });
    setPvBusy(false);
    if (ok && data) setPv(data); else setMsg({ kind: 'error', text: error });
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    const { ok, error } = await sendJson('/api/messages/rules', 'PATCH', {
      ...r,
      minDebt: r.minDebt ?? '',
      daysBefore: r.daysBefore ?? '',
    });
    setSaving(false);
    setMsg(ok ? { kind: 'ok', text: 'Saqlandi' } : { kind: 'error', text: error });
  }

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-fg flex items-center gap-2">
            {EVENT_LABELS[r.event]}
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                r.enabled ? 'bg-success-soft text-success-ink' : 'bg-surface-3 text-muted'
              }`}
            >
              {r.enabled ? 'Yoqilgan' : "O'chiq"}
            </span>
          </h3>
          <p className="text-xs text-muted mt-0.5">{r.hint}</p>
        </div>
        <Check checked={r.enabled} onChange={(v) => set('enabled', v)} label="Yoqish" disabled={!canEdit} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Check checked={r.sendSms} onChange={(v) => set('sendSms', v)} label="SMS" disabled={!canEdit} />
        <Check
          checked={r.sendTelegram}
          onChange={(v) => set('sendTelegram', v)}
          label={telegramConnected ? 'Telegram' : 'Telegram (bot ulanmagan)'}
          disabled={!canEdit}
        />
        <Check checked={r.toStudent} onChange={(v) => set('toStudent', v)} label="O'quvchiga" disabled={!canEdit} />
        <Check checked={r.toParent} onChange={(v) => set('toParent', v)} label="Ota-onaga" disabled={!canEdit} />
      </div>
      {(r.event === 'TRIAL_REMINDER' || r.event === 'SUBSCRIPTION_EXPIRY') && (
        <label className="block space-y-1 max-w-xs">
          <span className="text-xs font-semibold text-fg-2">Necha kun oldin yuborilsin (0–30)</span>
          <input type="number" min={0} max={30} value={r.daysBefore ?? ''} onChange={(e) => set('daysBefore', e.target.value === '' ? null : Number(e.target.value))} disabled={!canEdit} className={inputCls} />
        </label>
      )}
      {r.event === 'UPCOMING_PAYMENT' && (
        <label className="block space-y-1 max-w-xs">
          <span className="text-xs font-semibold text-fg-2">Oyning qaysi kunlari (masalan: 3, 25)</span>
          <input value={r.daysOfMonth ?? ''} onChange={(e) => set('daysOfMonth', e.target.value)} disabled={!canEdit} placeholder="3, 25" className={inputCls} />
        </label>
      )}
      {r.event === 'DEBT' && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">Oyning qaysi kunlari (masalan: 5, 20)</span>
            <input
              value={r.daysOfMonth ?? ''}
              onChange={(e) => set('daysOfMonth', e.target.value)}
              disabled={!canEdit}
              placeholder="Bo'sh = har kuni"
              className={inputCls}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">Qarz shu summadan katta bo&apos;lsa (so&apos;m)</span>
            <input
              type="number"
              min={0}
              value={r.minDebt ?? ''}
              onChange={(e) => set('minDebt', e.target.value === '' ? null : Number(e.target.value))}
              disabled={!canEdit}
              placeholder="0"
              className={inputCls}
            />
          </label>
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-4">
        {r.toStudent && (
          <SmsTextEditor label="O'quvchiga matn" value={r.studentText} onChange={(v) => set('studentText', v)} disabled={!canEdit} rows={3} />
        )}
        {r.toParent && (
          <SmsTextEditor label="Ota-onaga matn" value={r.parentText} onChange={(v) => set('parentText', v)} disabled={!canEdit} rows={3} />
        )}
      </div>
      <Notice msg={msg} />
      {pv && (
        <div className="rounded-xl border border-border bg-surface-2 p-3 text-sm space-y-2" data-testid={`preview-${r.event}`}>
          {r.toStudent && <PreviewLine label="O'quvchiga" p={pv.student} />}
          {r.toParent && <PreviewLine label="Ota-onaga" p={pv.parent} />}
          {pv.estimate ? (
            <p className="text-xs text-fg-2">Bugun yuboriladigan taxminiy xabarlar: <b>{pv.estimate.messages}</b> ta ({pv.estimate.candidates} nomzod), SMS qismlari: <b>{pv.estimate.smsParts}</b>.</p>
          ) : (
            <p className="text-xs text-muted">Bu hodisa voqea yuz berganda ishlaydi, shuning uchun oldindan son hisoblanmaydi.</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={preview} disabled={pvBusy} className={btnGhost}>
          {pvBusy && <Loader2 className="w-4 h-4 animate-spin" />}
          Ko&apos;rib chiqish
        </button>
        {canEdit && (
          <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Saqlash
          </button>
        )}
      </div>
    </section>
  );
}

function AutoTab({ telegramConnected }: { telegramConnected: boolean }) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ rules: Rule[]; canEdit: boolean }>('/api/messages/rules').then(({ ok, data }) => {
      if (ignore || !ok) return;
      setRules(data.rules);
      setCanEdit(data.canEdit);
    });
    return () => {
      ignore = true;
    };
  }, []);

  if (!rules) return <div className="h-40 rounded-2xl skeleton-shimmer" />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {canEdit
          ? "Qoida yoqilganda xabar avtomatik yuboriladi. Qarz eslatmasi va tug'ilgan kun har kuni ertalab tekshiriladi (bir kunda bir marta). Telegram yoqilsa, eski standart Telegram xabari o'rniga shu matn yuboriladi."
          : "Avtomatik xabarlarni faqat admin o'zgartira oladi."}
        {' '}
        Tug&apos;ilgan sana o&apos;quvchi profilida (Foydalanuvchilar → tahrirlash) kiritiladi.
      </p>
      <QuietHours canEdit={canEdit} />
      {rules.map((r) => (
        <RuleCard key={r.event} initial={r} canEdit={canEdit} telegramConnected={telegramConnected} />
      ))}
    </div>
  );
}

// ===========================================================================
// Tarix
// ===========================================================================

interface LogRow {
  id: string;
  channel: string;
  kind: string;
  event: string | null;
  recipientType: string;
  recipientName: string | null;
  phone: string | null;
  telegramId: boolean | null;
  text: string;
  parts: number;
  status: string;
  error: string | null;
  createdAt: string;
  studentId: string | null;
  attempts?: number;
  retryable?: boolean;
}

function HistoryTab({ batchId, clearBatch }: { batchId: string; clearBatch: () => void }) {
  const [rows, setRows] = useState<LogRow[]>([]);
  const [summary, setSummary] = useState<{ status: string; count: number; parts: number }[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [retryMsg, setRetryMsg] = useState<Msg>(null);
  async function retry(ids?: string[]) {
    const { ok, data, error } = await sendJson<{ retried: number; skipped: number }>('/api/messages/retry', 'POST', ids ? { ids } : {});
    setRetryMsg(ok ? { kind: 'ok', text: `Qayta yuborildi: ${data?.retried ?? 0}${data?.skipped ? `, o'tkazib yuborildi: ${data.skipped}` : ''}` } : { kind: 'error', text: error });
    if (ok) await load(page);
  }

  const url = (p: number) => {
    const sp = new URLSearchParams({ page: String(p) });
    if (channel) sp.set('channel', channel);
    if (status) sp.set('status', status);
    if (kind) sp.set('kind', kind);
    if (q.trim()) sp.set('q', q.trim());
    if (batchId) sp.set('batchId', batchId);
    return `/api/messages/logs?${sp.toString()}`;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function apply({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setRows(data.rows || []);
      setSummary(data.summary || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
      setPage(data.page || 1);
    }
    setLoading(false);
  }

  async function load(p = 1) {
    setLoading(true);
    apply(await fetchJson(url(p)));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(url(1)).then((r) => {
      if (!ignore) apply(r);
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, status, kind, batchId]);

  const selectCls = 'px-3 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none';

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-col md:flex-row gap-3">
        <form
          className="flex-1 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            load(1);
          }}
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ism, telefon yoki matn..."
            aria-label="Tarixdan qidirish"
            className={inputCls}
          />
        </form>
        <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Kanal" className={selectCls}>
          <option value="">Barcha kanallar</option>
          <option value="SMS">SMS</option>
          <option value="TELEGRAM">Telegram</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Holat" className={selectCls}>
          <option value="">Barcha holatlar</option>
          {['SENT', 'DRY_RUN', 'FAILED', 'PENDING', 'SKIPPED'].map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Turi" className={selectCls}>
          <option value="">Avtomatik va ommaviy</option>
          <option value="AUTO">Avtomatik</option>
          <option value="BULK">Ommaviy</option>
        </select>
        <button type="button" onClick={() => load(page)} className={btnGhost} aria-label="Yangilash">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {batchId && (
        <p className="text-xs text-fg-2">
          Faqat oxirgi yuborish ko&apos;rsatilmoqda.{' '}
          <button type="button" onClick={clearBatch} className="text-primary-ink hover:underline cursor-pointer">
            Hammasini ko&apos;rsatish
          </button>
        </p>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="px-2 py-1 rounded-lg bg-surface-3 text-fg-2">Jami: {total}</span>
        {summary.map((s) => (
          <span key={s.status} className={`px-2 py-1 rounded-lg ${STATUS_CLS[s.status] || 'bg-surface-3'}`}>
            {STATUS_LABELS[s.status] || s.status}: {s.count}
            {s.parts ? ` (${s.parts} SMS qism)` : ''}
          </span>
        ))}
      </div>

      {(status === 'FAILED' || summary.some((x) => x.status === 'FAILED')) && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => retry()} className={btnGhost} data-testid="retry-all">Xatolarni qayta yuborish</button>
          <Notice msg={retryMsg} />
        </div>
      )}
      {loading ? (
        <div className="space-y-2">
          <div className="h-10 rounded-xl skeleton-shimmer" />
          <div className="h-10 rounded-xl skeleton-shimmer" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState compact title={<>Xabarlar yo&apos;q.</>} />
      ) : (
        <div className="relative overflow-x-auto -mx-5 sm:-mx-6">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Sana</th>
                <th scope="col" className="px-4 py-3 font-semibold">Qabul qiluvchi</th>
                <th scope="col" className="px-4 py-3 font-semibold hidden md:table-cell">Telefon</th>
                <th scope="col" className="px-4 py-3 font-semibold">Matn</th>
                <th scope="col" className="px-4 py-3 font-semibold hidden sm:table-cell">Qism</th>
                <th scope="col" className="px-4 py-3 font-semibold">Holat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap text-fg-2">
                    {new Date(r.createdAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}
                    <div className="text-xs text-muted">
                      {r.channel === 'SMS' ? 'SMS' : 'Telegram'} · {r.kind === 'AUTO' ? EVENT_LABELS[r.event as MessageEvent] ?? 'Avto' : 'Ommaviy'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {r.studentId && r.recipientType === 'STUDENT' ? (
                      <Link href={`/dashboard/students/${r.studentId}`} className="font-medium text-fg hover:text-primary-ink hover:underline">
                        {r.recipientName}
                      </Link>
                    ) : (
                      <span className="font-medium text-fg">{r.recipientName}</span>
                    )}
                    <div className="text-xs text-muted">
                      {r.recipientType === 'PARENT' ? 'Ota-ona' : r.recipientType === 'LEAD' ? 'Lid' : "O'quvchi"}
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-fg-2 hidden md:table-cell">
                    {r.phone || (r.telegramId ? 'Telegram' : '—')}
                  </td>
                  <td className="px-4 py-3 text-fg-2 max-w-md whitespace-pre-wrap break-words">{r.text}</td>
                  <td className="px-4 py-3 text-fg-2 hidden sm:table-cell">{r.channel === 'SMS' ? r.parts : '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${STATUS_CLS[r.status] || ''}`}>
                      {STATUS_LABELS[r.status] || r.status}
                    </span>
                    {r.error && <div className="text-xs text-danger-ink mt-1 max-w-[14rem] break-words">{r.error}</div>}
                    {r.retryable && (
                      <button type="button" onClick={() => retry([r.id])} className="mt-1 text-xs text-primary-ink hover:underline cursor-pointer">
                        Qayta yuborish{r.attempts ? ` (${r.attempts})` : ''}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <button type="button" disabled={page <= 1} onClick={() => load(page - 1)} className={btnGhost}>
            Oldingi
          </button>
          <span className="text-muted">
            {page} / {pages}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => load(page + 1)} className={btnGhost}>
            Keyingi
          </button>
        </div>
      )}
    </section>
  );
}

// ===========================================================================
// Sahifa
// ===========================================================================

export default function MessagesManager({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<Tab>('send');
  const [options, setOptions] = useState<Options | null>(null);
  const [batchId, setBatchId] = useState('');

  async function reload() {
    const { ok, data } = await fetchJson<Options>('/api/messages/audience');
    if (ok) setOptions(data);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<Options>('/api/messages/audience').then(({ ok, data }) => {
      if (!ignore && ok) setOptions(data);
    });
    return () => {
      ignore = true;
    };
  }, []);

  const tabs: { key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'send', label: 'Yuborish', icon: Send },
    { key: 'templates', label: 'Shablonlar', icon: FileText },
    { key: 'auto', label: 'Avtomatik', icon: Zap },
    { key: 'history', label: 'Tarix', icon: History },
  ];

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <PageTitle
          icon={<MessagesSquare />}
          title="Xabarlar"
          description="SMS va Telegram: ommaviy yuborish, shablonlar, avtomatik xabarlar va tarix."
        />
        {options && (
          <div className="flex flex-col items-start sm:items-end gap-1">
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                options.smsMode === 'LIVE' ? 'bg-success-soft text-success-ink' : 'bg-warning-soft text-warning-ink'
              }`}
            >
              {options.smsMode === 'LIVE' ? 'SMS: Eskiz ulangan' : 'SMS: sinov rejimi'}
            </span>
            {isAdmin && (
              <Link href="/dashboard/settings" className="text-xs text-primary-ink hover:underline">
                SMS provayder sozlamalari
              </Link>
            )}
          </div>
        )}
      </div>

      <Tabs
        label="Xabarlar bo'limlari"
        idPrefix="messages"
        value={tab}
        onChange={setTab}
        items={tabs.map((t) => ({ value: t.key, label: t.label, icon: <t.icon className="w-4 h-4" aria-hidden /> }))}
      />

      {!options ? (
        <div className="h-40 rounded-2xl skeleton-shimmer" />
      ) : tab === 'send' ? (
        <SendTab
          options={options}
          onSent={(id) => {
            setBatchId(id);
            setTab('history');
          }}
        />
      ) : tab === 'templates' ? (
        <TemplatesTab templates={options.templates} onChange={reload} />
      ) : tab === 'auto' ? (
        <AutoTab telegramConnected={options.telegramConnected} />
      ) : (
        <HistoryTab batchId={batchId} clearBatch={() => setBatchId('')} />
      )}
    </div>
  );
}
