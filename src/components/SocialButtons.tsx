'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { BLOCKED_LOGIN_MESSAGE } from '@/lib/platform-core';
import { useRouter, useSearchParams } from 'next/navigation';
import { ExternalLink, Loader2, Send } from 'lucide-react';
import Modal from '@/components/ui/Modal';

/** Login/register sahifalaridagi URL xato kodlari uchun matnlar */
export const SOCIAL_ERRORS: Record<string, string> = {
  google_not_configured:
    'Google orqali kirish hali sozlanmagan. Administrator GOOGLE_CLIENT_ID va GOOGLE_CLIENT_SECRET ni kiritishi kerak.',
  google_disabled: 'Google orqali kirish hozircha o‘chirilgan. Telegram orqali kiring.',
  google_cancelled: 'Google orqali kirish bekor qilindi.',
  google_state: 'Sessiya muddati tugadi. Qaytadan urinib ko‘ring.',
  google_failed: 'Google bilan bog‘lanishda xatolik. Qaytadan urinib ko‘ring.',
  inactive: 'Akkauntingiz faolsizlantirilgan. Administratorga murojaat qiling.',
  center_blocked: BLOCKED_LOGIN_MESSAGE,
};

/** URL dagi ?error=... kodini foydalanuvchiga tushunarli matn qilib ko'rsatadi */
export function SocialErrorBanner() {
  const code = useSearchParams().get('error');
  const message = code ? SOCIAL_ERRORS[code] : null;
  if (!message) return null;
  return (
    <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
      {message}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z"
      />
    </svg>
  );
}

/**
 * Telegram bot orqali kirish yoki ulash oynasi. Bot havolasi ochiladi,
 * foydalanuvchi «Start» ni bosgach, sahifa holatni tekshirib turadi.
 */
export function TelegramFlow({
  open,
  purpose,
  center,
  onClose,
  onDone,
}: {
  open: boolean;
  purpose: 'login' | 'register' | 'link' | 'superadmin';
  /** Markaz kirish sahifasi: shu markazning o'z boti ishlatiladi */
  center?: string;
  onClose: () => void;
  onDone: (redirect?: string) => void;
}) {
  return (
    <Modal
      open={open}
      title={
        purpose === 'link'
          ? 'Telegramni ulash'
          : purpose === 'superadmin'
            ? 'Superadmin panelga kirish'
            : purpose === 'register'
            ? "Telegram orqali ro'yxatdan o'tish"
            : 'Telegram orqali kirish'
      }
      onClose={onClose}
    >
      {open && <TelegramFlowBody purpose={purpose} center={center} onDone={onDone} />}
    </Modal>
  );
}

function TelegramFlowBody({
  purpose,
  center,
  onDone,
}: {
  purpose: 'login' | 'register' | 'link' | 'superadmin';
  center?: string;
  onDone: (redirect?: string) => void;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };

    fetch('/api/auth/telegram/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, center }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        setStarting(false);
        if (!res.ok) {
          setError(data.error || 'Telegram bilan bog‘lanib bo‘lmadi');
          return;
        }
        setUrl(data.url);
        const startedAt = Date.now();
        timer = setInterval(async () => {
          if (Date.now() - startedAt > 10 * 60 * 1000) {
            stop();
            setError('Vaqt tugadi. Oynani yopib, qaytadan urinib ko‘ring.');
            return;
          }
          const r = await fetch('/api/auth/telegram/status', { cache: 'no-store' }).catch(
            () => null
          );
          const s = r ? await r.json().catch(() => null) : null;
          if (cancelled || !s || s.status === 'pending') return;
          stop();
          if (s.status === 'ok' || s.status === 'linked') onDoneRef.current(s.redirect);
          else if (s.status === 'expired')
            setError('So‘rov muddati tugadi. Oynani yopib, qaytadan urinib ko‘ring.');
          else setError(s.error || 'Xatolik yuz berdi');
        }, 2000);
      })
      .catch(() => {
        if (!cancelled) {
          setStarting(false);
          setError('Server bilan aloqa uzildi');
        }
      });

    return () => {
      cancelled = true;
      stop();
    };
  }, [purpose, center]);

  return (
    <div className="space-y-4 text-sm text-fg-2">
      {error ? (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink">
          {error}
        </div>
      ) : starting ? (
        <div className="flex items-center gap-2 text-muted">
          <Loader2 className="w-4 h-4 animate-spin" /> Tayyorlanmoqda…
        </div>
      ) : (
        <>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Pastdagi tugma orqali botni oching.</li>
            <li>
              Botda <b>«Start»</b> (yoki «Запустить») tugmasini bosing.
            </li>
            {purpose !== 'link' && (
              <li>{purpose === 'superadmin' ? 'Botga telefon raqamingizni yuboring.' : 'Bot so‘rasa, telefon raqamingizni yuboring.'}</li>
            )}
            <li>
              Shu sahifaga qayting —{' '}
              {purpose === 'link' ? 'akkaunt ulanadi.' : 'tizimga avtomatik kirasiz.'}
            </li>
          </ol>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-info hover:bg-info-hover text-white font-semibold transition"
          >
            <Send className="w-4 h-4" />
            Telegram botni ochish
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <p className="flex items-center justify-center gap-2 text-xs text-muted">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Tasdiqlash kutilmoqda…
          </p>
        </>
      )}
    </div>
  );
}

/** Google kirish faqat NEXT_PUBLIC_GOOGLE_SIGNIN=1 bo'lsa ko'rinadi (hozircha o'chirilgan) */
const GOOGLE_ON = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === '1';

/** Telegram (asosiy) va ixtiyoriy Google tugmasi (login va register sahifalari uchun) */
export default function SocialButtons(props: { mode?: 'login' | 'register' }) {
  return (
    <Suspense fallback={null}>
      <SocialButtonsInner {...props} />
    </Suspense>
  );
}

interface CenterInfo {
  name: string;
  botUsername: string | null;
}

function SocialButtonsInner({ mode = 'login' }: { mode?: 'login' | 'register' }) {
  const router = useRouter();
  const [tgOpen, setTgOpen] = useState(false);
  // Markaz kirish sahifasi: /login?markaz=<slug> — xodim va o'quvchilar markaz boti orqali kiradi
  const sp = useSearchParams();
  const slug = mode === 'login' ? (sp.get('markaz') || '').trim().toLowerCase() : '';
  const [centerInfo, setCenterInfo] = useState<CenterInfo | null>(null);

  useEffect(() => {
    if (!slug) return;
    let ignore = false;
    fetch(`/api/auth/telegram/center?markaz=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: CenterInfo | null) => {
        if (!ignore && d) setCenterInfo(d);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [slug]);

  return (
    <>
      <div className="space-y-3">
        {centerInfo && (
          <p className="text-center text-sm text-fg-2">
            <b className="text-fg">{centerInfo.name}</b>
            {centerInfo.botUsername ? ` · @${centerInfo.botUsername}` : ''}
          </p>
        )}
        <button
          type="button"
          onClick={() => setTgOpen(true)}
          className="w-full py-3 px-3 rounded-xl bg-info hover:bg-info-hover text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
          {mode === 'register' ? 'Telegram orqali ro‘yxatdan o‘tish' : 'Telegram orqali kirish'}
        </button>
        {GOOGLE_ON && (
          <a
            href="/api/auth/google"
            className="w-full py-2.5 px-3 rounded-xl border border-border hover:bg-surface-2 text-xs font-medium text-fg-2 flex items-center justify-center gap-2 transition"
          >
            <GoogleIcon />
            Google
          </a>
        )}
      </div>
      <TelegramFlow
        open={tgOpen}
        purpose={mode === 'register' ? 'register' : 'login'}
        center={slug || undefined}
        onClose={() => setTgOpen(false)}
        onDone={(redirect) => {
          setTgOpen(false);
          router.push(redirect || '/dashboard');
          router.refresh();
        }}
      />
    </>
  );
}
