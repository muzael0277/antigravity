'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import { Field, inputClass } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { fmtDateTime, type Meta } from './types';

type Tab = 'stages' | 'sources' | 'reasons' | 'forms' | 'keys';

const BASE_LABEL: Record<string, string> = { NEW: 'Yangi', CONTACTED: "Bog'lanildi", TRIAL: 'Sinov darsi', ENROLLED: "O'quvchi bo'ldi", LOST: 'Rad etildi' };
const COLORS: Record<string, string> = { primary: "Ko'k", info: 'Havorang', warning: 'Sariq', success: 'Yashil', danger: 'Qizil', neutral: 'Kulrang' };

/** Lid sozlamalari: bosqichlar, manbalar, rad etish sabablari, ommaviy formalar, API kalitlari */
export default function LeadSettingsDialog({ meta, onClose, onChanged }: { meta: Meta; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<Tab>('stages');
  return (
    <Modal open title="Lid sozlamalari" onClose={onClose} size="lg">
      <div className="space-y-4">
        <Tabs<Tab>
          label="Sozlamalar bo'limi"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'stages', label: 'Bosqichlar' },
            { value: 'sources', label: 'Manbalar' },
            { value: 'reasons', label: 'Rad sabablari' },
            { value: 'forms', label: 'Formalar' },
            { value: 'keys', label: 'API kalitlar' },
          ]}
        />
        {tab === 'stages' && <StagesPanel meta={meta} onChanged={onChanged} />}
        {tab === 'sources' && <NamedPanel kind="sources" label="Manba" items={meta.sources} onChanged={onChanged} />}
        {tab === 'reasons' && <NamedPanel kind="reasons" label="Sabab" items={meta.reasons} onChanged={onChanged} />}
        {tab === 'forms' && <FormsPanel meta={meta} />}
        {tab === 'keys' && <KeysPanel meta={meta} />}
      </div>
    </Modal>
  );
}

function ErrorLine({ text }: { text: string }) {
  return text ? <p role="alert" className="text-sm text-danger-ink">{text}</p> : null;
}

function StagesPanel({ meta, onChanged }: { meta: Meta; onChanged: () => void }) {
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [base, setBase] = useState('CONTACTED');
  const [color, setColor] = useState('primary');
  const stages = [...meta.stages].sort((a, b) => a.position - b.position);

  async function call(method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) {
    setError('');
    const r = await sendJson(url, method, body);
    if (!r.ok) setError(r.error);
    else onChanged();
    return r.ok;
  }
  async function move(i: number, dir: -1 | 1) {
    const a = stages[i];
    const b = stages[i + dir];
    if (!b) return;
    // Joylarni almashtirish: tartib raqamlari takrorlanmasligi uchun ikkalasi ham yangilanadi
    const pa = i + dir;
    const pb = i;
    if (!(await call('PATCH', '/api/leads/settings/stages', { id: a.id, position: pa }))) return;
    await call('PATCH', '/api/leads/settings/stages', { id: b.id, position: pb });
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Bosqich turi hisobotlar va AI uchun kerak: har bir bosqich 5 ta turdan biriga bog&apos;lanadi.</p>
      <ErrorLine text={error} />
      <ul className="space-y-2">
        {stages.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 p-2 rounded-xl border border-border bg-surface">
            <input
              aria-label="Bosqich nomi"
              defaultValue={s.name}
              className={`${inputClass} flex-1 min-w-[8rem]`}
              onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && call('PATCH', '/api/leads/settings/stages', { id: s.id, name: e.target.value })}
            />
            <select aria-label="Rang" defaultValue={s.color} className={`${inputClass} w-28`} onChange={(e) => call('PATCH', '/api/leads/settings/stages', { id: s.id, color: e.target.value })}>
              {Object.entries(COLORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <Badge>{BASE_LABEL[s.baseStatus]}</Badge>
            <label className="text-xs flex items-center gap-1">
              <input type="checkbox" checked={s.isActive} onChange={(e) => call('PATCH', '/api/leads/settings/stages', { id: s.id, isActive: e.target.checked })} /> Faol
            </label>
            <Button size="icon" variant="ghost" aria-label="Yuqoriga" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /></Button>
            <Button size="icon" variant="ghost" aria-label="Pastga" disabled={i === stages.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /></Button>
            <Button size="icon" variant="ghost" aria-label="O'chirish" onClick={() => call('DELETE', `/api/leads/settings/stages?id=${s.id}`)}><Trash2 className="w-4 h-4 text-danger" /></Button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await call('POST', '/api/leads/settings/stages', { name, baseStatus: base, color })) setName('');
        }}
      >
        <Field label="Yangi bosqich" className="flex-1 min-w-[8rem]">{(id) => <input id={id} required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Turi">{(id) => <select id={id} className={inputClass} value={base} onChange={(e) => setBase(e.target.value)}>{Object.entries(BASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
        <Field label="Rang">{(id) => <select id={id} className={inputClass} value={color} onChange={(e) => setColor(e.target.value)}>{Object.entries(COLORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
        <Button type="submit" icon={<Plus className="w-4 h-4" />}>Qo&apos;shish</Button>
      </form>
    </div>
  );
}

function NamedPanel({ kind, label, items, onChanged }: { kind: 'sources' | 'reasons'; label: string; items: { id: string; name: string; isActive: boolean }[]; onChanged: () => void }) {
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  async function call(method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) {
    setError('');
    const r = await sendJson(url, method, body);
    if (!r.ok) setError(r.error);
    else onChanged();
    return r.ok;
  }
  const url = `/api/leads/settings/${kind}`;
  return (
    <div className="space-y-3">
      <ErrorLine text={error} />
      <ul className="space-y-2">
        {items.map((s) => (
          <li key={s.id} className="flex items-center gap-2 p-2 rounded-xl border border-border bg-surface">
            <input aria-label={`${label} nomi`} defaultValue={s.name} className={`${inputClass} flex-1`} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && call('PATCH', url, { id: s.id, name: e.target.value })} />
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={s.isActive} onChange={(e) => call('PATCH', url, { id: s.id, isActive: e.target.checked })} /> Faol</label>
            <Button size="icon" variant="ghost" aria-label="O'chirish" onClick={() => call('DELETE', `${url}?id=${s.id}`)}><Trash2 className="w-4 h-4 text-danger" /></Button>
          </li>
        ))}
      </ul>
      <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await call('POST', url, { name })) setName(''); }}>
        <Field label={`Yangi ${label.toLowerCase()}`} className="flex-1">{(id) => <input id={id} required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button type="submit" icon={<Plus className="w-4 h-4" />}>Qo&apos;shish</Button>
      </form>
    </div>
  );
}

interface FormRow { id: string; name: string; slug: string; title: string | null; isActive: boolean; submissions: number; sourceId: string | null; config: { standard?: Record<string, string>; custom?: { key: string; label: string; type: string; required: boolean; options?: string[] }[] } | null }
const FIELD_LABEL: Record<string, string> = { course: 'Kurs', branch: 'Filial', preferredTime: 'Qulay vaqt', comment: 'Izoh' };

function FormsPanel({ meta }: { meta: Meta }) {
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [std, setStd] = useState<Record<string, string>>({ course: 'optional', branch: 'off', preferredTime: 'optional', comment: 'off' });
  const [customText, setCustomText] = useState('');
  const [origin] = useState(() => (typeof window === 'undefined' ? '' : window.location.origin));

  function load() {
    return fetchJson<{ forms: FormRow[] }>('/api/leads/forms').then(({ ok, data }) => ok && setForms(data.forms));
  }
  useEffect(() => {
    let ignore = false;
    fetchJson<{ forms: FormRow[] }>('/api/leads/forms').then(({ ok, data }) => {
      if (!ignore && ok) setForms(data.forms);
    });
    return () => {
      ignore = true;
    };
  }, []);

  // "Yosh|text", "Daraja|select:A1,A2,B1", "Talaba|text*" ("*" — majburiy)
  function parseCustom() {
    return customText.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
      const [labelRaw, specRaw = 'text'] = line.split('|');
      const required = specRaw.trim().endsWith('*');
      const spec = specRaw.trim().replace(/\*$/, '');
      const [type, opts] = spec.split(':');
      const label = labelRaw.trim();
      const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field';
      return { key: /^[a-z]/.test(key) ? key : `f_${key}`, label, type: type || 'text', required, ...(type === 'select' ? { options: (opts || '').split(',').map((o) => o.trim()).filter(Boolean) } : {}) };
    });
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const r = await sendJson('/api/leads/forms', 'POST', { name, sourceId: sourceId || null, config: { standard: std, custom: parseCustom() } });
    if (!r.ok) return setError(r.error);
    setName('');
    setCustomText('');
    load();
  }
  async function patch(id: string, body: Record<string, unknown>) {
    setError('');
    const r = await sendJson('/api/leads/forms', 'PATCH', { id, ...body });
    if (!r.ok) setError(r.error);
    load();
  }
  async function remove(id: string) {
    const r = await sendJson(`/api/leads/forms?id=${id}`, 'DELETE');
    if (!r.ok) setError(r.error);
    load();
  }
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">Ommaviy forma kirish talab qilmaydi. UTM parametrlar (utm_source, utm_campaign…) havoladan avtomatik olinadi: <code>/f/manzil?utm_source=instagram</code></p>
      <ErrorLine text={error} />
      <ul className="space-y-2">
        {(forms ?? []).map((f) => (
          <li key={f.id} className="p-3 rounded-xl border border-border bg-surface flex flex-wrap items-center gap-2 text-sm">
            <b className="min-w-0 break-words">{f.name}</b>
            <Badge tone={f.isActive ? 'success' : 'neutral'}>{f.isActive ? 'Faol' : "O'chiq"}</Badge>
            <span className="text-xs text-muted">{f.submissions} ta yuborilgan</span>
            <code className="text-xs bg-surface-3 px-2 py-1 rounded break-all">{origin}/f/{f.slug}</code>
            <Button size="icon" variant="ghost" aria-label="Havolani nusxalash" onClick={() => navigator.clipboard?.writeText(`${origin}/f/${f.slug}`)}><Copy className="w-4 h-4" /></Button>
            <Button size="sm" variant="secondary" onClick={() => patch(f.id, { isActive: !f.isActive })}>{f.isActive ? "O'chirish" : 'Yoqish'}</Button>
            <Button size="icon" variant="ghost" aria-label="Formani o'chirish" onClick={() => remove(f.id)}><Trash2 className="w-4 h-4 text-danger" /></Button>
          </li>
        ))}
      </ul>
      <form onSubmit={create} className="space-y-3 p-3 rounded-xl bg-surface-2">
        <h3 className="text-sm font-bold text-fg">Yangi forma</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Nomi" required>{(id) => <input id={id} required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Manba">{(id) => <select id={id} className={inputClass} value={sourceId} onChange={(e) => setSourceId(e.target.value)}><option value="">Boshqa</option>{meta.sources.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
          {Object.entries(FIELD_LABEL).map(([k, v]) => (
            <Field key={k} label={v}>
              {(id) => (
                <select id={id} className={inputClass} value={std[k]} onChange={(e) => setStd((s) => ({ ...s, [k]: e.target.value }))}>
                  <option value="off">Ko&apos;rsatilmaydi</option>
                  <option value="optional">Ixtiyoriy</option>
                  <option value="required">Majburiy</option>
                </select>
              )}
            </Field>
          ))}
        </div>
        <Field label="Maxsus maydonlar" hint="Har qatorda bittadan: Nomi|text, Yosh|number*, Daraja|select:A1,A2,B1 (* — majburiy)">
          {(id) => <textarea id={id} rows={3} className={inputClass} value={customText} onChange={(e) => setCustomText(e.target.value)} />}
        </Field>
        <Button type="submit" icon={<Plus className="w-4 h-4" />}>Forma yaratish</Button>
      </form>
    </div>
  );
}

interface KeyRow { id: string; name: string; keyPrefix: string; rateLimitPerMin: number; lastUsedAt: string | null; revokedAt: string | null; sourceId: string | null }

function KeysPanel({ meta }: { meta: Meta }) {
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [rate, setRate] = useState('60');
  const [sourceId, setSourceId] = useState('');
  const [fresh, setFresh] = useState('');

  function load() {
    return fetchJson<{ keys: KeyRow[] }>('/api/leads/keys').then(({ ok, data }) => ok && setKeys(data.keys));
  }
  useEffect(() => {
    let ignore = false;
    fetchJson<{ keys: KeyRow[] }>('/api/leads/keys').then(({ ok, data }) => {
      if (!ignore && ok) setKeys(data.keys);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const r = await sendJson<{ key: string }>('/api/leads/keys', 'POST', { name, rateLimitPerMin: Number(rate), sourceId: sourceId || null });
    if (!r.ok) return setError(r.error);
    setFresh(r.data.key);
    setName('');
    load();
  }
  async function revoke(id: string) {
    const r = await sendJson(`/api/leads/keys?id=${id}`, 'DELETE');
    if (!r.ok) setError(r.error);
    load();
  }
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">Tashqi sayt yoki bot lid yuborishi uchun: <code>POST /api/public/leads</code>, sarlavha <code>Authorization: Bearer &lt;kalit&gt;</code>. Batafsil: docs/LEAD_API.md</p>
      <ErrorLine text={error} />
      {fresh && (
        <div role="status" className="p-3 rounded-xl bg-warning-soft border border-warning-line text-sm text-warning-ink space-y-1">
          <p className="font-semibold">Kalit faqat hozir ko&apos;rsatiladi, nusxalab oling:</p>
          <code className="block break-all bg-surface px-2 py-1 rounded">{fresh}</code>
          <Button size="sm" variant="secondary" icon={<Copy className="w-3.5 h-3.5" />} onClick={() => navigator.clipboard?.writeText(fresh)}>Nusxalash</Button>
        </div>
      )}
      <ul className="space-y-2">
        {(keys ?? []).map((k) => (
          <li key={k.id} className="p-3 rounded-xl border border-border bg-surface flex flex-wrap items-center gap-2 text-sm">
            <KeyRound className="w-4 h-4 text-muted" />
            <b>{k.name}</b>
            <code className="text-xs bg-surface-3 px-2 py-1 rounded">{k.keyPrefix}…</code>
            <span className="text-xs text-muted">{k.rateLimitPerMin}/daqiqa</span>
            <span className="text-xs text-muted">Oxirgi: {fmtDateTime(k.lastUsedAt)}</span>
            {k.revokedAt ? <Badge tone="danger">Bekor qilingan</Badge> : <Button size="sm" variant="danger" onClick={() => revoke(k.id)}>Bekor qilish</Button>}
          </li>
        ))}
      </ul>
      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <Field label="Kalit nomi" required className="flex-1 min-w-[8rem]">{(id) => <input id={id} required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="So'rov/daqiqa">{(id) => <input id={id} type="number" min={1} max={600} className={`${inputClass} w-28`} value={rate} onChange={(e) => setRate(e.target.value)} />}</Field>
        <Field label="Manba">{(id) => <select id={id} className={inputClass} value={sourceId} onChange={(e) => setSourceId(e.target.value)}><option value="">Boshqa</option>{meta.sources.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
        <Button type="submit" icon={<Plus className="w-4 h-4" />}>Kalit yaratish</Button>
      </form>
    </div>
  );
}
