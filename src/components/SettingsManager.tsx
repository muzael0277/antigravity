'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Send,
  Settings,
  TriangleAlert,
  UserCog,
} from 'lucide-react';
import type { Role } from '@prisma/client';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { uz } from '@/i18n/uz';
import { TelegramFlow } from '@/components/SocialButtons';
import CenterInfoCard from '@/components/CenterInfoCard';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface SettingsUser {
  fullName: string;
  phone: string | null;
  email: string | null;
  role: Role;
  telegramId: string | null;
}

type Msg = { kind: 'ok' | 'error'; text: string } | null;

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white transition';

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-bold text-slate-900">{title}</h2>
          {description && <p className="text-xs text-slate-500 mt-0.5">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <div
      role={msg.kind === 'error' ? 'alert' : 'status'}
      className={`p-3 rounded-xl text-sm border ${
        msg.kind === 'ok'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : 'bg-red-50 border-red-200 text-red-700'
      }`}
    >
      {msg.text}
    </div>
  );
}

// ---------------- Mening Telegramim ----------------

function MyTelegramSection({
  linked,
  botUsername,
  isAdmin,
}: {
  linked: boolean;
  botUsername: string | null;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [flowOpen, setFlowOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  async function unlink() {
    const { ok, error } = await sendJson('/api/auth/me', 'PATCH', { unlinkTelegram: true });
    if (!ok) return error;
    router.refresh();
  }

  return (
    <Section
      icon={Send}
      title="Mening Telegramim"
      description="Ulangandan keyin bot orqali davomat, to'lov, vazifa va buyruqlar haqida xabar olasiz."
    >
      {linked ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="flex-1 text-sm text-emerald-700 inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Telegram ulangan{botUsername ? ` (@${botUsername})` : ''}
          </p>
          {botUsername && (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              Botni ochish <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setUnlinking(true)}
            className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            Uzish
          </button>
        </div>
      ) : botUsername ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">
            Telegram hali ulanmagan. Tugmani bosing, so&apos;ng botda «Start» ni bosing.
          </p>
          <button
            type="button"
            onClick={() => setFlowOpen(true)}
            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Telegramni ulash
          </button>
        </div>
      ) : (
        <p className="text-sm text-slate-500">
          {isAdmin
            ? "Avval pastdagi «Markaz Telegram boti» bo'limida botingizni qo'shing — keyin o'zingiz va xodimlaringiz ulana olasiz."
            : "O'quv markazingiz hali Telegram bot qo'shmagan. Administratorga murojaat qiling."}
        </p>
      )}

      <TelegramFlow
        open={flowOpen}
        purpose="link"
        onClose={() => setFlowOpen(false)}
        onDone={() => {
          setFlowOpen(false);
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={unlinking}
        title="Telegramni uzish"
        confirmLabel="Uzish"
        message="Bot orqali xabarlar kelmay qoladi. Istalgan vaqtda qayta ulashingiz mumkin."
        onClose={() => setUnlinking(false)}
        onConfirm={unlink}
      />
    </Section>
  );
}

// ---------------- Markaz Telegram boti (admin) ----------------

interface BotStatus {
  connected: boolean;
  needsReconnect?: boolean;
  username?: string;
  working?: boolean;
  lastError?: string | null;
  linkedUsers?: number;
}

function CenterBotSection() {
  const router = useRouter();
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [removing, setRemoving] = useState(false);

  async function load() {
    const { ok, data } = await fetchJson<BotStatus>('/api/settings/telegram-bot');
    if (ok) setStatus(data);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<BotStatus>('/api/settings/telegram-bot').then(({ ok, data }) => {
      if (!ignore && ok) setStatus(data);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const { ok, data, error } = await sendJson<{ username: string }>(
      '/api/settings/telegram-bot',
      'POST',
      { token }
    );
    setSaving(false);
    if (!ok) {
      setMsg({ kind: 'error', text: error });
      return;
    }
    setToken('');
    setMsg({ kind: 'ok', text: `@${data.username} boti ulandi! Endi yuqoridagi «Telegramni ulash» tugmasini bosing.` });
    await load();
    router.refresh();
  }

  async function disconnect() {
    const { ok, error } = await sendJson('/api/settings/telegram-bot', 'DELETE');
    if (!ok) return error;
    setMsg(null);
    await load();
    router.refresh();
  }

  return (
    <Section
      icon={Bot}
      title="Markaz Telegram boti"
      description="O'quv markazingizning o'z boti. Xodimlar, o'quvchilar va ota-onalar shu botga ulanadi."
    >
      <Notice msg={msg} />

      {!status ? (
        <p className="text-sm text-slate-400 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Tekshirilmoqda…
        </p>
      ) : status.connected ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 min-w-0">
            <a
              href={`https://t.me/${status.username}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-slate-900 hover:text-sky-600"
            >
              @{status.username}
            </a>
            <p className="text-xs mt-0.5">
              {status.working ? (
                <span className="text-emerald-600 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ishlayapti · {status.linkedUsers ?? 0} ta
                  foydalanuvchi ulangan
                </span>
              ) : (
                <span className="text-amber-600 inline-flex items-center gap-1">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  Telegram bilan aloqa tekshirilmadi{status.lastError ? `: ${status.lastError}` : ''}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRemoving(true)}
            className="px-4 py-2 rounded-xl border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer"
          >
            Botni uzish
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {status.needsReconnect && (
            <Notice msg={{ kind: 'error', text: "Bot tokenini o'qib bo'lmadi — iltimos, tokenni qayta kiriting." }} />
          )}
          <ol className="list-decimal pl-5 text-sm text-slate-600 space-y-1">
            <li>
              Telegram&apos;da{' '}
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-600 font-semibold hover:underline"
              >
                @BotFather
              </a>{' '}
              ni oching va <code className="text-xs bg-slate-100 px-1 rounded">/newbot</code> yuboring.
            </li>
            <li>Bot nomini va username ni (oxiri «bot» bilan tugaydi) kiriting.</li>
            <li>BotFather bergan tokenni pastga joylang va «Botni ulash» ni bosing.</li>
          </ol>
          <form onSubmit={connect} className="flex flex-col sm:flex-row gap-3">
            <input
              aria-label="Bot tokeni"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="123456789:AAH..."
              autoComplete="off"
              spellCheck={false}
              className={`${inputCls} font-mono`}
            />
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Botni ulash
            </button>
          </form>
          <p className="text-[11px] text-slate-400">
            Token shifrlangan holda saqlanadi va hech kimga ko&apos;rsatilmaydi.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={removing}
        title="Botni uzish"
        confirmLabel="Uzish"
        message="Bot markazdan uziladi va foydalanuvchilarga xabarlar boshqa kelmaydi. Keyin yana ulash mumkin."
        onClose={() => setRemoving(false)}
        onConfirm={disconnect}
      />
    </Section>
  );
}

// ---------------- Profil va parol ----------------

function ProfileSection({ user }: { user: SettingsUser }) {
  const router = useRouter();
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone || '');
  const [email, setEmail] = useState(user.email || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const { ok, error } = await sendJson('/api/auth/me', 'PATCH', { fullName, phone, email });
    setSaving(false);
    setMsg(ok ? { kind: 'ok', text: "Ma'lumotlar saqlandi" } : { kind: 'error', text: error });
    if (ok) router.refresh();
  }

  return (
    <Section icon={UserCog} title="Mening profilim" description={`Rol: ${uz.roles[user.role]}`}>
      <Notice msg={msg} />
      <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor="st-name" className="block text-xs font-medium text-slate-600 mb-1">
            Ism familiya *
          </label>
          <input
            id="st-name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="st-phone" className="block text-xs font-medium text-slate-600 mb-1">
            Telefon
          </label>
          <input
            id="st-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+998901234567"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="st-email" className="block text-xs font-medium text-slate-600 mb-1">
            Email
          </label>
          <input
            id="st-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Saqlash
          </button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (next !== confirm) {
      setMsg({ kind: 'error', text: 'Yangi parol va tasdiqlash bir xil emas' });
      return;
    }
    setSaving(true);
    const { ok, error } = await sendJson('/api/auth/me', 'PATCH', {
      currentPassword: current,
      newPassword: next,
    });
    setSaving(false);
    if (ok) {
      setCurrent('');
      setNext('');
      setConfirm('');
    }
    setMsg(ok ? { kind: 'ok', text: "Parol o'zgartirildi" } : { kind: 'error', text: error });
  }

  return (
    <Section icon={KeyRound} title="Parolni o'zgartirish">
      <Notice msg={msg} />
      <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="st-cur" className="block text-xs font-medium text-slate-600 mb-1">
            Joriy parol
          </label>
          <input
            id="st-cur"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="st-new" className="block text-xs font-medium text-slate-600 mb-1">
            Yangi parol *
          </label>
          <input
            id="st-new"
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="st-conf" className="block text-xs font-medium text-slate-600 mb-1">
            Tasdiqlang *
          </label>
          <input
            id="st-conf"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-3 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-sm font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Parolni yangilash
          </button>
        </div>
      </form>
    </Section>
  );
}

// ---------------- Sahifa ----------------

export default function SettingsManager({
  user,
  botUsername,
  center,
}: {
  user: SettingsUser;
  /** Foydalanuvchi ulanadigan bot (markaz boti, bo'lmasa platforma boti) */
  botUsername: string | null;
  /** Faqat admin uchun */
  center: { name: string; phone: string | null; address: string | null } | null;
}) {
  const isAdmin = user.role === 'ADMIN';
  return (
    <div className="space-y-6 animate-fade-in-up">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
          <Settings className="w-6 h-6 text-blue-600" />
          Sozlamalar
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Telegram, profil va parol{isAdmin ? ", markaz boti va markaz ma'lumotlari" : ''}.
        </p>
      </div>

      <MyTelegramSection linked={!!user.telegramId} botUsername={botUsername} isAdmin={isAdmin} />
      {isAdmin && <CenterBotSection />}
      <ProfileSection user={user} />
      <PasswordSection />
      {isAdmin && center && <CenterInfoCard center={center} />}
    </div>
  );
}
