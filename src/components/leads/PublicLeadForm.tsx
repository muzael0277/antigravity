'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Button from '@/components/ui/Button';
import { Field, inputClass } from '@/components/ui/Field';

interface FormConfig {
  centerName: string;
  title: string;
  description: string | null;
  config: {
    standard: Record<string, 'off' | 'optional' | 'required'>;
    custom: { key: string; label: string; type: 'text' | 'number' | 'select'; required: boolean; options?: string[] }[];
  };
  courses: string[];
  branches: string[];
}

/** Ommaviy forma. UTM parametrlar va referrer sahifa havolasidan avtomatik olinadi. */
export default function PublicLeadForm({ slug }: { slug: string }) {
  const [cfg, setCfg] = useState<FormConfig | null>(null);
  const [missing, setMissing] = useState(false);
  const [v, setV] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  useEffect(() => {
    let ignore = false;
    fetchJson<FormConfig>(`/api/public/lead-forms/${slug}`).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setCfg(data);
      else setMissing(true);
    });
    return () => {
      ignore = true;
    };
  }, [slug]);

  const set = (k: string, val: string) => setV((s) => ({ ...s, [k]: val }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const q = new URLSearchParams(window.location.search);
    const utm: Record<string, string> = {};
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const val = q.get(k);
      if (val) utm[k] = val;
    }
    const r = await sendJson<{ message?: string }>(`/api/public/lead-forms/${slug}`, 'POST', {
      fullName: v.fullName,
      phone: v.phone,
      courseName: v.courseName,
      branchName: v.branchName,
      preferredTime: v.preferredTime,
      comment: v.comment,
      website: v.website, // bot tuzog'i: odam ko'rmaydi
      customFields: custom,
      referrer: document.referrer || undefined,
      ...utm,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(r.data.message || 'Rahmat!');
  }

  if (missing) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <p className="text-fg-2">Forma topilmadi yoki o&apos;chirilgan.</p>
      </main>
    );
  }
  if (!cfg) return <main className="min-h-screen flex items-center justify-center p-6"><div className="w-full max-w-md h-64 rounded-2xl skeleton-shimmer" /></main>;

  const std = cfg.config.standard;
  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-surface-2">
      <div className="w-full max-w-md bg-surface rounded-2xl border border-border shadow-sm p-6 space-y-4">
        {done ? (
          <div role="status" className="text-center space-y-3 py-6">
            <CheckCircle2 className="w-12 h-12 text-success mx-auto" />
            <p className="text-fg font-semibold">{done}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <p className="text-xs text-muted">{cfg.centerName}</p>
              <h1 className="text-xl font-bold text-fg">{cfg.title}</h1>
              {cfg.description && <p className="text-sm text-fg-2 mt-1">{cfg.description}</p>}
            </div>
            {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
            <Field label="Ism va familiya" required>{(id) => <input id={id} required className={inputClass} value={v.fullName ?? ''} onChange={(e) => set('fullName', e.target.value)} autoComplete="name" />}</Field>
            <Field label="Telefon" required>{(id) => <input id={id} required type="tel" placeholder="+998 90 123 45 67" className={inputClass} value={v.phone ?? ''} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" />}</Field>
            {std.course !== 'off' && (
              <Field label="Kurs" required={std.course === 'required'}>
                {(id) =>
                  cfg.courses.length > 0 ? (
                    <select id={id} required={std.course === 'required'} className={inputClass} value={v.courseName ?? ''} onChange={(e) => set('courseName', e.target.value)}>
                      <option value="">Tanlang…</option>
                      {cfg.courses.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  ) : (
                    <input id={id} required={std.course === 'required'} className={inputClass} value={v.courseName ?? ''} onChange={(e) => set('courseName', e.target.value)} />
                  )
                }
              </Field>
            )}
            {std.branch !== 'off' && cfg.branches.length > 0 && (
              <Field label="Filial" required={std.branch === 'required'}>
                {(id) => (
                  <select id={id} required={std.branch === 'required'} className={inputClass} value={v.branchName ?? ''} onChange={(e) => set('branchName', e.target.value)}>
                    <option value="">Tanlang…</option>
                    {cfg.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                )}
              </Field>
            )}
            {std.preferredTime !== 'off' && (
              <Field label="Qulay vaqt" required={std.preferredTime === 'required'}>{(id) => <input id={id} required={std.preferredTime === 'required'} placeholder="Masalan: kechqurun 18:00 dan keyin" className={inputClass} value={v.preferredTime ?? ''} onChange={(e) => set('preferredTime', e.target.value)} />}</Field>
            )}
            {cfg.config.custom.map((c) => (
              <Field key={c.key} label={c.label} required={c.required}>
                {(id) =>
                  c.type === 'select' ? (
                    <select id={id} required={c.required} className={inputClass} value={custom[c.key] ?? ''} onChange={(e) => setCustom((s) => ({ ...s, [c.key]: e.target.value }))}>
                      <option value="">Tanlang…</option>
                      {(c.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input id={id} required={c.required} type={c.type === 'number' ? 'number' : 'text'} className={inputClass} value={custom[c.key] ?? ''} onChange={(e) => setCustom((s) => ({ ...s, [c.key]: e.target.value }))} />
                  )
                }
              </Field>
            ))}
            {std.comment !== 'off' && (
              <Field label="Izoh" required={std.comment === 'required'}>{(id) => <textarea id={id} rows={2} required={std.comment === 'required'} className={inputClass} value={v.comment ?? ''} onChange={(e) => set('comment', e.target.value)} />}</Field>
            )}
            {/* Bot tuzog'i: ko'rinmaydi, klaviatura bilan ham yetib bo'lmaydi */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
              <label>Veb-sayt<input tabIndex={-1} autoComplete="off" value={v.website ?? ''} onChange={(e) => set('website', e.target.value)} /></label>
            </div>
            <Button type="submit" loading={busy} className="w-full">Yuborish</Button>
          </form>
        )}
      </div>
    </main>
  );
}
