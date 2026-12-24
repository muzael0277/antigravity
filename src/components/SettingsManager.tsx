'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Loader2,
  MessageCircle,
  Send,
  Settings,
  ShieldCheck,
  TriangleAlert,
  UserCog,
  Wallet,
  Crown,
} from 'lucide-react';
import type { Role } from '@prisma/client';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { uz } from '@/i18n/uz';
import { TelegramFlow } from '@/components/SocialButtons';
import CenterInfoCard from '@/components/CenterInfoCard';
import MiniAppSettings from '@/components/miniapp/MiniAppSettings';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import SmsSettingsSection from '@/components/SmsSettingsSection';
import { PageTitle } from '@/components/ui/PageHeader';
import {
  FIRST_PERIOD_LABELS,
  FIRST_PERIOD_RULES,
  HOLIDAY_RULE_LABELS,
  HOLIDAY_RULES,
  MAX_GRACE_DAYS,
  DEFAULT_POLICY,
  type BillingPolicy,
} from '@/lib/billing-cycles';

interface SettingsUser {
  fullName: string;
  phone: string | null;
  email: string | null;
  role: Role;
  telegramId: string | null;
}

type Msg = { kind: 'ok' | 'error'; text: string } | null;

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 bg-surface transition';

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
    <section className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary-ink flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-bold text-fg">{title}</h2>
          {description && <p className="text-xs text-muted mt-0.5">{description}</p>}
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
          ? 'bg-success-soft border-success-line text-success-ink'
          : 'bg-danger-soft border-danger-line text-danger-ink'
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
          <p className="flex-1 text-sm text-success-ink inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Telegram ulangan{botUsername ? ` (@${botUsername})` : ''}
          </p>
          {botUsername && (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-info hover:bg-info-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              Botni ochish <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setUnlinking(true)}
            className="px-4 py-2 rounded-xl border border-border text-sm font-medium text-fg-2 hover:bg-surface-2 cursor-pointer"
          >
            Uzish
          </button>
        </div>
      ) : botUsername ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="flex-1 text-sm text-fg-2">
            Telegram hali ulanmagan. Tugmani bosing, so&apos;ng botda «Start» ni bosing.
          </p>
          <button
            type="button"
            onClick={() => setFlowOpen(true)}
            className="px-4 py-2 rounded-xl bg-info hover:bg-info-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Telegramni ulash
          </button>
        </div>
      ) : (
        <p className="text-sm text-muted">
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
  loginUrl?: string;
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
        <p className="text-sm text-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Tekshirilmoqda…
        </p>
      ) : status.connected ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 min-w-0">
            <a
              href={`https://t.me/${status.username}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-fg hover:text-info-ink"
            >
              @{status.username}
            </a>
            <p className="text-xs mt-0.5">
              {status.working ? (
                <span className="text-success-ink inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ishlayapti · {status.linkedUsers ?? 0} ta
                  foydalanuvchi ulangan
                </span>
              ) : (
                <span className="text-warning-ink inline-flex items-center gap-1">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  Telegram bilan aloqa tekshirilmadi{status.lastError ? `: ${status.lastError}` : ''}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRemoving(true)}
            className="px-4 py-2 rounded-xl border border-danger-line text-sm font-medium text-danger-ink hover:bg-danger-soft cursor-pointer"
          >
            Botni uzish
          </button>
        </div>
      ) : null}
      {status?.connected && status.loginUrl && (
        <div className="mt-4 p-3 rounded-xl bg-info-soft border border-info-line text-sm">
          <p className="font-semibold text-fg mb-1">Xodimlar va o&apos;quvchilar uchun kirish havolasi</p>
          <p className="text-xs text-fg-2 mb-2">
            Ular saytga shu havola orqali sizning botingiz bilan kiradi. Avval ularni CRM&apos;ga telefon
            raqami bilan qo&apos;shing.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              readOnly
              aria-label="Kirish havolasi"
              value={status.loginUrl}
              onFocus={(e) => e.currentTarget.select()}
              className={`${inputCls} font-mono text-xs`}
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(status.loginUrl || '');
                setMsg({ kind: 'ok', text: 'Havola nusxalandi' });
              }}
              className="px-4 py-2 rounded-xl bg-info hover:bg-info-hover text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              Nusxalash
            </button>
          </div>
        </div>
      )}
      {status && !status.connected && (
        <div className="space-y-4">
          {status.needsReconnect && (
            <Notice msg={{ kind: 'error', text: "Bot tokenini o'qib bo'lmadi — iltimos, tokenni qayta kiriting." }} />
          )}
          <ol className="list-decimal pl-5 text-sm text-fg-2 space-y-1">
            <li>
              Telegram&apos;da{' '}
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noopener noreferrer"
                className="text-info-ink font-semibold hover:underline"
              >
                @BotFather
              </a>{' '}
              ni oching va <code className="text-xs bg-surface-3 px-1 rounded">/newbot</code> yuboring.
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
              className="px-5 py-2.5 rounded-xl bg-info hover:bg-info-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Botni ulash
            </button>
          </form>
          <p className="text-[11px] text-muted">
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

// ---------------- Ijtimoiy tarmoqlar (AI agent) ----------------

type SocialStatus = {
  channel: 'INSTAGRAM' | 'FACEBOOK';
  label: string;
  connected: boolean;
  needsReconnect: boolean;
  externalId: string | null;
  enabled: boolean;
  tokenMasked: string | null;
  verifyToken: string | null;
  webhookUrl: string;
};

type SocialPayload = {
  channels: SocialStatus[];
  telegram: { connected: boolean; username: string | null; aiEnabled: boolean };
};

const SOCIAL_STEPS: Record<SocialStatus['channel'], string[]> = {
  FACEBOOK: [
    "developers.facebook.com saytida Business turidagi app yarating va Messenger mahsulotini qo'shing.",
    "Messenger → Webhooks bo'limida Callback URL va Verify token ni quyidagicha kiriting, «messages» maydonini yoqing.",
    "Sahifangiz Page ID si, Page access token va App Secret ni pastdagi formaga kiriting.",
  ],
  INSTAGRAM: [
    "developers.facebook.com saytida app yarating va Instagram mahsulotini qo'shing (Instagram professional hisob kerak).",
    "Webhooks bo'limida Callback URL va Verify token ni kiriting, «messages» maydonini yoqing.",
    "Instagram hisob ID si, shu hisobga bog'langan Page access token va App Secret ni formaga kiriting.",
  ],
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="text-xs font-medium text-fg-2 mb-1">{label}</p>
      <div className="flex gap-2">
        <input readOnly value={value} aria-label={label} className={`${inputCls} font-mono text-xs`} />
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="px-3 rounded-xl border border-border text-xs font-medium text-fg-2 hover:bg-surface-2 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" /> {copied ? 'Nusxalandi' : 'Nusxa'}
        </button>
      </div>
    </div>
  );
}

function SocialChannelCard({
  item,
  onChanged,
  onMsg,
}: {
  item: SocialStatus;
  onChanged: () => void;
  onMsg: (m: Msg) => void;
}) {
  const [form, setForm] = useState({ externalId: '', accessToken: '', appSecret: '' });
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const idLabel = item.channel === 'INSTAGRAM' ? 'Instagram hisob ID' : 'Facebook Page ID';

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onMsg(null);
    const { ok, data, error } = await sendJson<{ message: string }>('/api/settings/social-channels', 'POST', {
      channel: item.channel,
      ...form,
    });
    setSaving(false);
    if (!ok) {
      onMsg({ kind: 'error', text: error });
      return;
    }
    setForm({ externalId: '', accessToken: '', appSecret: '' });
    onMsg({ kind: 'ok', text: data.message });
    onChanged();
  }

  async function toggle() {
    const { ok, error } = await sendJson('/api/settings/social-channels', 'PATCH', {
      channel: item.channel,
      enabled: !item.enabled,
    });
    if (!ok) {
      onMsg({ kind: 'error', text: error });
      return;
    }
    onChanged();
  }

  async function disconnect() {
    const { ok, error } = await sendJson(`/api/settings/social-channels?channel=${item.channel}`, 'DELETE');
    if (!ok) return error;
    onMsg(null);
    onChanged();
  }

  return (
    <div className="rounded-xl border border-border p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-fg">{item.label}</p>
          <p className="text-xs mt-0.5">
            {!item.connected ? (
              <span className="text-muted">Ulanmagan</span>
            ) : item.needsReconnect ? (
              <span className="text-warning-ink">Kalitni o&apos;qib bo&apos;lmadi, qayta kiriting</span>
            ) : item.enabled ? (
              <span className="text-success-ink inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> AI javob beryapti
              </span>
            ) : (
              <span className="text-muted">Ulangan, AI javobi o&apos;chirilgan</span>
            )}
          </p>
        </div>
        {item.connected && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={toggle}
              className="px-3 py-2 rounded-xl border border-border text-xs font-medium text-fg-2 hover:bg-surface-2 cursor-pointer"
            >
              {item.enabled ? "AI javobini o'chirish" : "AI javobini yoqish"}
            </button>
            <button
              type="button"
              onClick={() => setRemoving(true)}
              className="px-3 py-2 rounded-xl border border-danger-line text-xs font-medium text-danger-ink hover:bg-danger-soft cursor-pointer"
            >
              Uzish
            </button>
          </div>
        )}
      </div>

      <details className="text-sm text-fg-2">
        <summary className="cursor-pointer text-xs font-semibold text-info-ink">Qanday ulanadi? (yo&apos;riqnoma)</summary>
        <ol className="list-decimal pl-5 space-y-1 mt-2 text-xs">
          {SOCIAL_STEPS[item.channel].map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </details>

      {item.connected && !item.needsReconnect && (
        <div className="space-y-3">
          <p className="text-xs text-muted">
            {idLabel}: <span className="font-mono">{item.externalId}</span> · Token: <span className="font-mono">{item.tokenMasked}</span>
          </p>
          <CopyField label="Webhook URL (Meta'ga kiriting)" value={item.webhookUrl} />
          {item.verifyToken && <CopyField label="Verify token (Meta'ga kiriting)" value={item.verifyToken} />}
        </div>
      )}

      {(!item.connected || item.needsReconnect) && (
        <form onSubmit={connect} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            aria-label={idLabel}
            required
            value={form.externalId}
            onChange={(e) => setForm({ ...form, externalId: e.target.value })}
            placeholder={idLabel}
            inputMode="numeric"
            className={`${inputCls} font-mono`}
          />
          <input
            aria-label="Access token"
            required
            type="password"
            autoComplete="off"
            value={form.accessToken}
            onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
            placeholder="Access token"
            className={`${inputCls} font-mono`}
          />
          <input
            aria-label="App secret"
            required
            type="password"
            autoComplete="off"
            value={form.appSecret}
            onChange={(e) => setForm({ ...form, appSecret: e.target.value })}
            placeholder="App secret"
            className={`${inputCls} font-mono sm:col-span-2`}
          />
          <div className="sm:col-span-2 flex justify-between items-center gap-3">
            <p className="text-[11px] text-muted">Kalitlar shifrlangan holda saqlanadi va qayta ko&apos;rsatilmaydi.</p>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Ulash
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={removing}
        title={`${item.label} ni uzish`}
        confirmLabel="Uzish"
        message="Kalitlar o'chiriladi va AI bu kanalda javob bermaydi. Suhbat tarixi saqlanib qoladi. Keyin qayta ulash mumkin."
        onClose={() => setRemoving(false)}
        onConfirm={disconnect}
      />
    </div>
  );
}

function TelegramAiCard({
  telegram,
  onChanged,
  onMsg,
}: {
  telegram: SocialPayload['telegram'];
  onChanged: () => void;
  onMsg: (m: Msg) => void;
}) {
  async function toggle() {
    const { ok, error } = await sendJson('/api/settings/social-channels', 'PATCH', {
      channel: 'TELEGRAM',
      enabled: !telegram.aiEnabled,
    });
    if (!ok) {
      onMsg({ kind: 'error', text: error });
      return;
    }
    onMsg(null);
    onChanged();
  }

  return (
    <div className="rounded-xl border border-border p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-fg">Telegram (markaz boti)</p>
          <p className="text-xs mt-0.5">
            {!telegram.connected ? (
              <span className="text-muted">Avval yuqoridagi «Markaz Telegram boti» bo&apos;limida botni ulang</span>
            ) : telegram.aiEnabled ? (
              <span className="text-success-ink inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> @{telegram.username} AI javob beryapti
              </span>
            ) : (
              <span className="text-muted">@{telegram.username} ulangan, AI javobi o&apos;chirilgan</span>
            )}
          </p>
        </div>
        {telegram.connected && (
          <button
            type="button"
            onClick={toggle}
            className="px-3 py-2 rounded-xl border border-border text-xs font-medium text-fg-2 hover:bg-surface-2 cursor-pointer"
          >
            {telegram.aiEnabled ? "AI javobini o'chirish" : "AI javobini yoqish"}
          </button>
        )}
      </div>
      <p className="text-xs text-muted">
        Ro&apos;yxatdan o&apos;tmagan odam botga yozsa, AI markaz kurslari, filiallari va guruhlar jadvali bo&apos;yicha javob beradi.
        O&apos;quvchi, to&apos;lov va boshqa shaxsiy ma&apos;lumotlar hech qachon ko&apos;rsatilmaydi.
      </p>
    </div>
  );
}

type AccountLink = { channel: string; linkedAt: string };
const CHANNEL_NAME: Record<string, string> = { INSTAGRAM: 'Instagram', FACEBOOK: 'Facebook' };

/** Har qanday rol: o'z Instagram/Facebook hisobini ulash (kod orqali) */
function MyChannelsSection() {
  const [links, setLinks] = useState<AccountLink[] | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetchJson<{ links: AccountLink[] }>('/api/social/link-code');
    if (res.ok) setLinks(res.data.links);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ links: AccountLink[] }>('/api/social/link-code').then(({ ok, data }) => {
      if (!ignore && ok) setLinks(data.links);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function createCode() {
    setBusy(true);
    const { ok, data, error } = await sendJson<{ code: string; expiresAt: string }>('/api/social/link-code', 'POST');
    setBusy(false);
    if (!ok) return setMsg({ kind: 'error', text: error || 'Kod yaratib bo\'lmadi' });
    setMsg(null);
    setCode(data);
  }

  async function unlinkAll() {
    setBusy(true);
    const { ok, error } = await sendJson('/api/social/link-code', 'DELETE');
    setBusy(false);
    if (!ok) return setMsg({ kind: 'error', text: error || 'Uzib bo\'lmadi' });
    setMsg({ kind: 'ok', text: 'Instagram/Facebook ulanishlari uzildi.' });
    setCode(null);
    load();
  }

  return (
    <Section
      icon={MessageCircle}
      title="Mening Instagram / Facebook hisobim"
      description="Ulangan hisobingiz orqali markaz sahifasiga yozsangiz, AI sizning ma'lumotlaringizga oid savollarga javob beradi."
    >
      <Notice msg={msg} />
      {links && links.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <CheckCircle2 className="w-4 h-4 text-success-ink" />
          <span className="text-fg-2">
            Ulangan: {links.map((l) => CHANNEL_NAME[l.channel] ?? l.channel).join(', ')}
          </span>
          <button
            type="button"
            onClick={unlinkAll}
            disabled={busy}
            className="ml-2 text-xs text-danger-ink hover:underline disabled:opacity-50"
          >
            Uzish
          </button>
        </div>
      )}
      {code ? (
        <div className="rounded-xl border border-primary-line bg-primary-soft p-4 space-y-2">
          <p className="text-sm text-fg-2">
            Instagram yoki Facebook&apos;da markaz sahifasiga quyidagi xabarni yuboring:
          </p>
          <p className="font-mono text-2xl font-bold tracking-widest text-primary-ink">/ulash {code.code}</p>
          <p className="text-xs text-muted">
            Kod 10 daqiqa amal qiladi va faqat bir marta ishlaydi. Uni boshqalarga bermang.
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={createCode}
          disabled={busy}
          className="px-5 py-2.5 rounded-xl bg-info hover:bg-info-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Ulash kodini olish
        </button>
      )}
    </Section>
  );
}

function SocialChannelsSection() {
  const [data, setData] = useState<SocialPayload | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  async function load() {
    const res = await fetchJson<SocialPayload>('/api/settings/social-channels');
    if (res.ok) setData(res.data);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<SocialPayload>('/api/settings/social-channels').then(({ ok, data }) => {
      if (!ignore && ok) setData(data);
    });
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <Section
      icon={MessageCircle}
      title="Ijtimoiy tarmoqlar (AI agent)"
      description="Telegram, Instagram va Facebook'dagi mijozlarga AI agent o'zi javob beradi."
    >
      <Notice msg={msg} />
      {!data ? (
        <p className="text-sm text-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
        </p>
      ) : (
        <>
          <TelegramAiCard telegram={data.telegram} onChanged={load} onMsg={setMsg} />
          {data.channels.map((item) => (
            <SocialChannelCard key={item.channel} item={item} onChanged={load} onMsg={setMsg} />
          ))}
        </>
      )}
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
          <label htmlFor="st-name" className="block text-xs font-medium text-fg-2 mb-1">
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
          <label htmlFor="st-phone" className="block text-xs font-medium text-fg-2 mb-1">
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
          <label htmlFor="st-email" className="block text-xs font-medium text-fg-2 mb-1">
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
            className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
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
          <label htmlFor="st-cur" className="block text-xs font-medium text-fg-2 mb-1">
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
          <label htmlFor="st-new" className="block text-xs font-medium text-fg-2 mb-1">
            Yangi parol *
          </label>
          <input
            id="st-new"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="Kamida 8 ta belgi (A-z)"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="st-conf" className="block text-xs font-medium text-fg-2 mb-1">
            Tasdiqlang *
          </label>
          <input
            id="st-conf"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs text-muted">
            Kamida 8 ta belgi, bo&apos;sh joysiz hamda katta va kichik harflar bo&apos;lsin. Parol yangilanganda boshqa qurilmalardagi sessiyalar yopiladi.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl border border-border hover:bg-surface-2 disabled:opacity-60 text-sm font-semibold text-fg-2 inline-flex items-center gap-2 cursor-pointer shrink-0"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Parolni yangilash
          </button>
        </div>
      </form>
    </Section>
  );
}

// ---------------- Hisob-kitob ----------------

function BillingSettingsSection() {
  const [billAbsent, setBillAbsent] = useState<boolean | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [policy, setPolicy] = useState<BillingPolicy>(DEFAULT_POLICY);
  const [graceText, setGraceText] = useState('0');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ billAbsentLessons: boolean; billingStartedAt: string | null; policy?: BillingPolicy }>(
      '/api/settings/billing'
    ).then(({ ok, data }) => {
      if (ignore || !ok) return;
      setBillAbsent(data.billAbsentLessons);
      setStartedAt(data.billingStartedAt);
      if (data.policy) {
        setPolicy(data.policy);
        setGraceText(String(data.policy.graceDays));
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function toggle(value: boolean) {
    setSaving(true);
    setMsg(null);
    const { ok, error } = await sendJson('/api/settings/billing', 'PATCH', { billAbsentLessons: value });
    setSaving(false);
    if (!ok) {
      setMsg({ kind: 'error', text: error });
      return;
    }
    setBillAbsent(value);
    setMsg({ kind: 'ok', text: 'Saqlandi. Keyingi davomatlardan boshlab amal qiladi.' });
  }

  async function savePolicy(patch: Partial<BillingPolicy>) {
    setSaving(true);
    setMsg(null);
    const { ok, data, error } = await sendJson<{ policy?: BillingPolicy }>('/api/settings/billing', 'PATCH', patch);
    setSaving(false);
    if (!ok) {
      setMsg({ kind: 'error', text: error });
      return;
    }
    if (data.policy) {
      setPolicy(data.policy);
      setGraceText(String(data.policy.graceDays));
    }
    setMsg({ kind: 'ok', text: 'Saqlandi. Faqat yangi hisoblanadigan davrlarga amal qiladi: yozilgan hisoblar o\'zgarmaydi.' });
  }

  return (
    <Section
      icon={Wallet}
      title="Hisob-kitob"
      description="Darsbay va paket to'lovida kelmagan darslar qanday hisoblanadi"
    >
      {billAbsent === null ? (
        <div className="h-10 rounded-xl skeleton-shimmer" />
      ) : (
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={billAbsent}
            disabled={saving}
            onChange={(e) => toggle(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-primary"
          />
          <span className="text-sm text-fg-2">
            O&apos;tgan darsga kelmagan (&quot;Kelmadi&quot;) o&apos;quvchidan ham dars puli yechilsin
            <span className="block text-xs text-muted mt-0.5">
              O&apos;chirilsa, faqat &quot;Keldi&quot; va &quot;Kechikdi&quot; belgilangan darslar hisoblanadi.
              Oylik to&apos;lovga ta&apos;sir qilmaydi.
            </span>
          </span>
        </label>
      )}
      {billAbsent !== null && (
        <div className="border-t border-border-subtle pt-4 space-y-3">
          <p className="text-sm font-semibold text-fg">Hisoblash qoidalari</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm text-fg-2">
              Birinchi (to&apos;liq bo&apos;lmagan) davr
              <select
                value={policy.firstPeriod}
                disabled={saving}
                onChange={(e) => savePolicy({ firstPeriod: e.target.value as BillingPolicy['firstPeriod'] })}
                className={`${inputCls} mt-1`}
              >
                {FIRST_PERIOD_RULES.map((r) => (
                  <option key={r} value={r}>
                    {FIRST_PERIOD_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-fg-2">
              Bayram kunlari
              <select
                value={policy.holidayRule}
                disabled={saving}
                onChange={(e) => savePolicy({ holidayRule: e.target.value as BillingPolicy['holidayRule'] })}
                className={`${inputCls} mt-1`}
              >
                {HOLIDAY_RULES.map((r) => (
                  <option key={r} value={r}>
                    {HOLIDAY_RULE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-fg-2">
              Imtiyozli kunlar (to&apos;lov muddatiga qo&apos;shiladi)
              <div className="flex gap-2 mt-1">
                <input
                  type="number"
                  min={0}
                  max={MAX_GRACE_DAYS}
                  value={graceText}
                  onChange={(e) => setGraceText(e.target.value)}
                  className={inputCls}
                />
                <button
                  type="button"
                  disabled={saving || graceText === String(policy.graceDays)}
                  onClick={() => savePolicy({ graceDays: Number(graceText) })}
                  className="px-4 rounded-xl border border-border hover:bg-surface-2 disabled:opacity-50 text-sm font-semibold text-fg-2 cursor-pointer"
                >
                  Saqlash
                </button>
              </div>
            </label>
            <label className="flex items-start gap-3 cursor-pointer sm:pt-6">
              <input
                type="checkbox"
                checked={policy.excusedBilled}
                disabled={saving}
                onChange={(e) => savePolicy({ excusedBilled: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-primary"
              />
              <span className="text-sm text-fg-2">
                Uzrli kelmagan darslar ham hisoblansin
                <span className="block text-xs text-muted mt-0.5">
                  O&apos;chirilsa, davomatda &quot;Uzrli&quot; belgilangan dars pulga kirmaydi.
                </span>
              </span>
            </label>
          </div>
        </div>
      )}
      {startedAt && (
        <p className="text-xs text-muted">
          Avtomatik hisoblash {new Date(startedAt).toLocaleDateString('ru-RU')} dan boshlangan: undan oldingi
          to&apos;lovlar balansga kirmaydi.
        </p>
      )}
      <Notice msg={msg} />
    </Section>
  );
}

// ---------------- Sahifa ----------------

// ---------------- Rollar va faollik tarixi (admin) ----------------

function AccessLinksSection() {
  const linkCls =
    'flex-1 p-4 rounded-xl border border-border hover:border-primary-line hover:bg-primary-soft/40 transition flex items-start gap-3';
  return (
    <Section
      icon={ShieldCheck}
      title="Boshqaruv"
      description="Huquqlar, tarif, AI agent va faollik tarixi."
    >
      <div className="grid sm:grid-cols-2 gap-3">
        <Link href="/dashboard/settings/roles" className={linkCls}>
          <ShieldCheck className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
          <span>
            <span className="block font-semibold text-fg text-sm">Rollar</span>
            <span className="block text-xs text-muted">Huquqlar matritsasi va maxsus rollar</span>
          </span>
        </Link>
        <Link href="/dashboard/settings/plan" className={linkCls}>
          <Crown className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
          <span>
            <span className="block font-semibold text-fg text-sm">Tarif</span>
            <span className="block text-xs text-muted">Tarif, cheklovlar va to&apos;lov</span>
          </span>
        </Link>
        <Link href="/dashboard/ai-agent" className={linkCls}>
          <Bot className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
          <span>
            <span className="block font-semibold text-fg text-sm">AI agent</span>
            <span className="block text-xs text-muted">Qaysi chatlarga AI javob beradi</span>
          </span>
        </Link>
        <Link href="/dashboard/audit" className={linkCls}>
          <History className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
          <span>
            <span className="block font-semibold text-fg text-sm">Faollik tarixi</span>
            <span className="block text-xs text-muted">Xodimlar amallari jurnali</span>
          </span>
        </Link>
      </div>
    </Section>
  );
}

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
      <PageTitle
        icon={<Settings />}
        title="Sozlamalar"
        description={<>Telegram, profil va parol{isAdmin ? ", markaz boti, ijtimoiy tarmoqlar va markaz ma'lumotlari" : ''}.</>}
      />

      {isAdmin && <AccessLinksSection />}
      <MyTelegramSection linked={!!user.telegramId} botUsername={botUsername} isAdmin={isAdmin} />
      {user.role !== 'TEACHER' && <MyChannelsSection />}
      {isAdmin && <CenterBotSection />}
      {isAdmin && <SocialChannelsSection />}
      {isAdmin && <BillingSettingsSection />}
      {isAdmin && <SmsSettingsSection />}
      <ProfileSection user={user} />
      <PasswordSection />
      {isAdmin && center && <CenterInfoCard center={center} />}
      {isAdmin && center && <MiniAppSettings />}
    </div>
  );
}
