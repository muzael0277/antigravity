'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useSearchParams } from 'next/navigation';
import { ChevronRight, Clock, MapPin, Phone, Send } from 'lucide-react';
import { readableTextColor } from '@/lib/miniapp-core';

interface Branding {
  appName: string | null; brandColor: string; logoUrl: string | null; welcomeText: string | null; centerName: string;
  contact: { phone: string | null; telegram: string | null; address: string | null; workHours: string | null };
}
interface Home {
  user: { fullName: string; role: string };
  branding: Branding;
  modules: { key: string; label: string; description: string; href: string }[];
  cards: { label: string; value: string; tone?: 'danger' | 'ok' }[];
}
type TgWebApp = { initData?: string; ready?: () => void; expand?: () => void };
declare global {
  interface Window { Telegram?: { WebApp?: TgWebApp } }
}

const money = (v: string) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('uz-UZ') : v);

/**
 * Telegram Mini App. Kirish: Telegram `initData` serverga yuboriladi va u yerda imzosi tekshiriladi;
 * foydalanuvchi shaxsi faqat server tekshiruvidan olinadi. Brauzerda (Telegramsiz) ochilsa — saytga kirish havolasi.
 */
export default function MiniApp() {
  const slug = (useSearchParams().get('markaz') || '').toLowerCase();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [sdk, setSdk] = useState(false);

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/miniapp/branding?markaz=${encodeURIComponent(slug)}`).then(async (r) => {
      const j = (await r.json().catch(() => ({}))) as { branding?: Branding; error?: string };
      if (r.ok && j.branding) setBranding(j.branding);
      else setError(j.error ?? 'Markaz topilmadi');
    });
  }, [slug]);

  useEffect(() => {
    if (!sdk || !slug) return;
    const wa = window.Telegram?.WebApp;
    wa?.ready?.();
    wa?.expand?.();
    const initData = wa?.initData || '';
    if (!initData) { Promise.resolve().then(() => setError('Bu ilova Telegram ichida ochilishi kerak.')); return; }
    fetch('/api/miniapp/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ markaz: slug, initData }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) { setError(j.error ?? 'Kirib bo‘lmadi'); return; }
        const h = await fetch('/api/miniapp/home');
        const hj = (await h.json().catch(() => ({}))) as Home & { error?: string };
        if (h.ok) setHome(hj); else setError(hj.error ?? 'Yuklab bo‘lmadi');
      });
  }, [sdk, slug]);

  const b = home?.branding ?? branding;
  const color = b?.brandColor ?? '#2563eb';
  const ink = readableTextColor(color);

  return (
    <main className="mx-auto min-h-screen max-w-md bg-bg pb-10" style={{ ['--mini-color' as string]: color }}>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={() => setSdk(true)} onLoad={() => setSdk(true)} />
      <header className="px-5 pb-6 pt-8" style={{ background: color, color: ink }}>
        <div className="flex items-center gap-3">
          {b?.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white/90 object-contain p-1" />
          )}
          <div>
            <h1 className="text-xl font-bold" data-testid="mini-title">{b?.appName ?? 'EXXO CRM'}</h1>
            {home && <p className="text-sm opacity-90">{home.user.fullName}</p>}
          </div>
        </div>
        {b?.welcomeText && <p className="mt-3 text-sm opacity-95" data-testid="mini-welcome">{b.welcomeText}</p>}
      </header>

      <div className="space-y-4 px-4 pt-4">
        {!slug && <p role="alert" className="rounded-xl bg-warning-soft p-3 text-sm text-warning-ink">Markaz ko‘rsatilmagan (?markaz=…).</p>}
        {error && (
          <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-ink" data-testid="mini-error">
            {error}
            {slug && <div className="mt-2"><Link href={`/login?markaz=${encodeURIComponent(slug)}`} className="underline">Saytga kirish</Link></div>}
          </div>
        )}
        {!home && !error && slug && <p className="text-center text-sm text-muted">Yuklanmoqda…</p>}

        {home && home.cards.length > 0 && (
          <section className="grid grid-cols-2 gap-3" data-testid="mini-cards">
            {home.cards.map((c, i) => (
              <div key={i} className="rounded-xl border border-border bg-surface p-3">
                <p className="text-xs text-muted">{c.label}</p>
                <p className={`text-lg font-bold ${c.tone === 'danger' ? 'text-danger-ink' : ''}`}>{money(c.value)}</p>
              </div>
            ))}
          </section>
        )}

        {home && (
          <nav aria-label="Modullar" className="space-y-2" data-testid="mini-modules">
            {home.modules.map((m) => (
              <Link key={m.key} href={m.href} className="flex items-center justify-between rounded-xl border border-border bg-surface p-4 active:bg-surface-2">
                <span>
                  <span className="block font-medium">{m.label}</span>
                  <span className="block text-xs text-muted">{m.description}</span>
                </span>
                <ChevronRight className="h-4 w-4 text-muted" />
              </Link>
            ))}
            {home.modules.length === 0 && <p className="text-sm text-muted">Hozircha modul yo‘q.</p>}
          </nav>
        )}

        {b && (b.contact.phone || b.contact.telegram || b.contact.address || b.contact.workHours) && (
          <section className="space-y-1.5 rounded-xl border border-border bg-surface p-4 text-sm" data-testid="mini-contact">
            <h2 className="font-semibold">Aloqa</h2>
            {b.contact.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted" /><a href={`tel:${b.contact.phone.replace(/[^+\d]/g, '')}`}>{b.contact.phone}</a></p>}
            {b.contact.telegram && <p className="flex items-center gap-2"><Send className="h-4 w-4 text-muted" />{b.contact.telegram}</p>}
            {b.contact.address && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted" />{b.contact.address}</p>}
            {b.contact.workHours && <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-muted" />{b.contact.workHours}</p>}
          </section>
        )}
      </div>
    </main>
  );
}
