'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Send, TriangleAlert } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';

interface BotStatus {
  configured: boolean;
  username?: string;
  reachable?: boolean;
  webhookOk?: boolean;
  webhookUrl?: string;
  expectedUrl?: string;
  lastError?: string | null;
}

/** Admin uchun: Telegram bot holati va webhookni bir bosishda o'rnatish */
export default function TelegramBotCard() {
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let ignore = false;
    fetchJson<BotStatus>('/api/telegram/setup').then(({ ok, data }) => {
      if (!ignore && ok) setStatus(data);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function setup() {
    setBusy(true);
    setError('');
    setMessage('');
    const { ok, error: err } = await sendJson('/api/telegram/setup', 'POST');
    setBusy(false);
    if (!ok) {
      setError(err);
      return;
    }
    setMessage('Bot ulandi! Endi foydalanuvchilar botga yozishi mumkin.');
    const { ok: ok2, data } = await fetchJson<BotStatus>('/api/telegram/setup');
    if (ok2) setStatus(data);
  }

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm mb-6 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
          <Send className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] uppercase tracking-wide font-semibold text-slate-400">
            Telegram bot
          </p>
          {!status ? (
            <p className="text-sm text-slate-400">Tekshirilmoqda…</p>
          ) : !status.configured ? (
            <p className="text-sm text-slate-600">
              Bot sozlanmagan. Vercel → Settings → Environment Variables bo&apos;limiga{' '}
              <code className="text-xs bg-slate-100 px-1 rounded">TELEGRAM_BOT_TOKEN</code> va{' '}
              <code className="text-xs bg-slate-100 px-1 rounded">TELEGRAM_BOT_USERNAME</code> qo&apos;shing.
            </p>
          ) : (
            <>
              <a
                href={`https://t.me/${status.username}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-slate-900 hover:text-sky-600"
              >
                @{status.username}
              </a>
              <p className="text-xs mt-0.5 flex items-center gap-1.5">
                {status.webhookOk ? (
                  <span className="text-emerald-600 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ishlayapti
                  </span>
                ) : (
                  <span className="text-amber-600 inline-flex items-center gap-1">
                    <TriangleAlert className="w-3.5 h-3.5" />
                    {status.reachable ? 'Webhook o‘rnatilmagan' : 'Telegram bilan aloqa yo‘q'}
                  </span>
                )}
              </p>
            </>
          )}
        </div>
        {status?.configured && (
          <button
            type="button"
            onClick={setup}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {status.webhookOk ? 'Qayta ulash' : 'Botni ulash'}
          </button>
        )}
      </div>
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {status?.configured && !status.webhookOk && status.lastError && (
        <p className="text-xs text-slate-400">Oxirgi xato: {status.lastError}</p>
      )}
    </div>
  );
}
