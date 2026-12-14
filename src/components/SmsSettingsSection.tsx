'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, MessageSquareText, TriangleAlert } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface SmsStatus {
  connected: boolean;
  needsReconnect: boolean;
  email: string | null;
  passwordMasked: string | null;
  from: string;
  source: 'CENTER' | 'ENV' | null;
  dryRun: boolean;
  dryRunEnv: boolean;
}

type Msg = { kind: 'ok' | 'error'; text: string } | null;

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white transition';

/** Sozlamalar → SMS provayder (Eskiz.uz). Faqat ADMIN. Parol faqat niqoblangan holda ko'rsatiladi. */
export default function SmsSettingsSection() {
  const [status, setStatus] = useState<SmsStatus | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [from, setFrom] = useState('4546');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  function apply(data: SmsStatus) {
    setStatus(data);
    setEmail(data.email || '');
    setFrom(data.from || '4546');
  }

  async function load() {
    const { ok, data } = await fetchJson<SmsStatus>('/api/settings/sms');
    if (ok) apply(data);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<SmsStatus>('/api/settings/sms').then(({ ok, data }) => {
      if (!ignore && ok) apply(data);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const { ok, data, error } = await sendJson<{ message: string }>('/api/settings/sms', 'POST', { email, password, from });
    setSaving(false);
    if (!ok) {
      setMsg({ kind: 'error', text: error });
      return;
    }
    setPassword('');
    setMsg({ kind: 'ok', text: data.message || 'Saqlandi' });
    load();
  }

  async function disconnect(): Promise<string | void> {
    const { ok, error } = await sendJson('/api/settings/sms', 'DELETE');
    if (!ok) return error;
    setMsg({ kind: 'ok', text: "Eskiz kalitlari o'chirildi" });
    load();
  }

  return (
    <section className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
          <MessageSquareText className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-bold text-slate-900">SMS provayder (Eskiz.uz)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            notify.eskiz.uz hisobingiz email va paroli. Kalitlar shifrlangan holda saqlanadi. Xabarlar va avtomatik qoidalar:{' '}
            <Link href="/dashboard/messages" className="text-blue-600 hover:underline">
              Xabarlar
            </Link>
            .
          </p>
        </div>
      </div>

      {!status ? (
        <div className="h-10 rounded-xl skeleton-shimmer" />
      ) : (
        <>
          {status.connected ? (
            <p className="text-sm text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Ulangan: {status.email} · parol {status.passwordMasked} · jo&apos;natuvchi {status.from}
            </p>
          ) : status.source === 'ENV' ? (
            <p className="text-sm text-slate-600">Markaz kaliti kiritilmagan: server (platforma) Eskiz hisobi ishlatiladi.</p>
          ) : (
            <p className="text-sm text-slate-600">Ulanmagan: SMS&apos;lar faqat tarixga &quot;Sinov&quot; holatida yoziladi.</p>
          )}
          {status.needsReconnect && (
            <p className="text-sm text-amber-700">Saqlangan parolni ochib bo&apos;lmadi, qayta kiriting.</p>
          )}
          {status.dryRunEnv && (
            <p className="text-sm text-amber-700 flex items-start gap-1.5">
              <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
              Serverda SMS_DRY_RUN yoqilgan: SMS provayderga yuborilmaydi (pul sarflanmaydi).
            </p>
          )}

          <form onSubmit={save} className="grid sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="off"
                className={inputCls}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Parol (Eskiz kabinetidagi maxfiy kalit)</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={status.connected ? "O'zgartirmaslik uchun bo'sh" : ''}
                required={!status.connected}
                autoComplete="new-password"
                className={inputCls}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Jo&apos;natuvchi nomi (nick)</span>
              <input value={from} onChange={(e) => setFrom(e.target.value)} maxLength={11} className={inputCls} />
            </label>
            <div className="sm:col-span-3 flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Tekshirish va saqlash
              </button>
              {status.connected && (
                <button
                  type="button"
                  onClick={() => setConfirmOff(true)}
                  className="px-4 py-2.5 rounded-xl border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  Uzish
                </button>
              )}
            </div>
          </form>
          <p className="text-xs text-slate-500">
            Saqlashda faqat Eskiz&apos;ga kirib tekshiriladi, SMS yuborilmaydi. Eskiz o&apos;z nick&apos;ingiz uchun matnlarni
            oldindan tasdiqlashni talab qilishi mumkin.
          </p>
        </>
      )}
      {msg && (
        <div
          role={msg.kind === 'error' ? 'alert' : 'status'}
          className={`p-3 rounded-xl text-sm border ${
            msg.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}
      <ConfirmDialog
        open={confirmOff}
        title="Eskiz'ni uzish"
        confirmLabel="Uzish"
        onClose={() => setConfirmOff(false)}
        onConfirm={disconnect}
        message="Kalitlar o'chiriladi. SMS'lar sinov rejimida yoziladi (yoki server kaliti ishlatiladi). Tarix saqlanadi."
      />
    </section>
  );
}
