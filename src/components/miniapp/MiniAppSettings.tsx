'use client';

import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import Button from '@/components/ui/Button';
import { inputClass } from '@/components/ui/Field';
import type { MiniAppConfig } from '@/lib/miniapp-core';

interface Data {
  config: MiniAppConfig;
  url: string;
  hasBot: boolean;
  modules: { key: string; label: string; roles: string[] }[];
}

/** Telegram Mini App brendingi: nom, rang, logo, salomlashuv, ko'rinadigan modullar, aloqa (faqat markaz administratori) */
export default function MiniAppSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<MiniAppConfig | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchJson<Data>('/api/settings/miniapp').then((r) => {
      if (r.ok) { setData(r.data); setCfg(r.data.config); }
    });
  }, []);

  if (!data || !cfg) return null;
  const set = (patch: Partial<MiniAppConfig>) => setCfg({ ...cfg, ...patch });

  async function save() {
    setBusy(true); setErr(''); setMsg('');
    const res = await fetch('/api/settings/miniapp', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cfg) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (res.ok) setMsg('Saqlandi'); else setErr(j.error ?? "Saqlab bo'lmadi");
  }
  async function menuButton() {
    setBusy(true); setErr(''); setMsg('');
    const res = await fetch('/api/settings/miniapp/menu-button', { method: 'POST' });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (res.ok) setMsg("Bot menyu tugmasi Mini App'ga o'rnatildi"); else setErr(j.error ?? "O'rnatib bo'lmadi");
  }

  return (
    <section className="mb-6 rounded-2xl border border-border bg-surface p-5 shadow-sm" data-testid="miniapp-settings">
      <h2 className="mb-1 flex items-center gap-2 font-bold"><Smartphone className="h-5 w-5 text-primary" /> Telegram Mini App</h2>
      <p className="mb-3 text-xs text-muted">Havola: <span className="select-all break-all">{data.url}</span></p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Ilova nomi
          <input className={inputClass} value={cfg.appName ?? ''} maxLength={40} onChange={(e) => set({ appName: e.target.value || null })} />
        </label>
        <label className="block text-sm">Asosiy rang
          <input type="color" aria-label="Asosiy rang" className={`${inputClass} h-10 p-1`} value={cfg.brandColor} onChange={(e) => set({ brandColor: e.target.value })} />
        </label>
        <label className="block text-sm sm:col-span-2">Logo manzili (https://…)
          <input className={inputClass} value={cfg.logoUrl ?? ''} onChange={(e) => set({ logoUrl: e.target.value || null })} />
        </label>
        <label className="block text-sm sm:col-span-2">Salomlashuv matni
          <textarea className={inputClass} rows={2} maxLength={300} value={cfg.welcomeText ?? ''} onChange={(e) => set({ welcomeText: e.target.value || null })} />
        </label>
        {(['phone', 'telegram', 'address', 'workHours'] as const).map((k) => (
          <label key={k} className="block text-sm">{{ phone: 'Telefon', telegram: 'Telegram', address: 'Manzil', workHours: 'Ish vaqti' }[k]}
            <input className={inputClass} value={cfg.contact[k] ?? ''} onChange={(e) => set({ contact: { ...cfg.contact, [k]: e.target.value || null } })} />
          </label>
        ))}
      </div>
      <fieldset className="mt-3 text-sm">
        <legend className="mb-1">Ko&apos;rinadigan modullar</legend>
        <div className="flex flex-wrap gap-2">
          {data.modules.map((m) => (
            <label key={m.key} className="flex items-center gap-1 rounded border border-border px-2 py-1">
              <input type="checkbox" checked={!cfg.hiddenModules.includes(m.key)} onChange={(e) => set({ hiddenModules: e.target.checked ? cfg.hiddenModules.filter((k) => k !== m.key) : [...cfg.hiddenModules, m.key] })} />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>
      {err && <p role="alert" className="mt-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="mt-2 text-sm text-success-ink">{msg}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button loading={busy} onClick={() => void save()}>Saqlash</Button>
        <Button variant="secondary" disabled={busy || !data.hasBot} onClick={() => void menuButton()} title={data.hasBot ? '' : "Avval markaz Telegram botini qo'shing"}>Bot menyusiga o&apos;rnatish</Button>
      </div>
    </section>
  );
}
