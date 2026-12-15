'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bot, Loader2, Pause, Phone, Play, RefreshCw, Save } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

interface Settings {
  aiAgentPaused: boolean;
  aiReplyTelegram: boolean;
  aiGroupMode: 'OFF' | 'MENTION' | 'ALL';
  aiReplyBusiness: boolean;
  aiBusinessScope: 'SELECTED' | 'ALL';
  aiOwnerPauseMin: number;
  aiInstructions: string | null;
}
interface ChatRow {
  id: string;
  source: string;
  chatId: string;
  title: string | null;
  mode: 'DEFAULT' | 'ON' | 'OFF';
  pausedUntil: string | null;
  lastMessageAt: string | null;
}
interface AgentData {
  settings: Settings;
  botUsername: string | null;
  plan: { name: string; aiAgent: boolean; aiAllChats: boolean };
  sources: Record<string, { label: string; status: string; defaultOn: boolean }>;
  socials: { channel: string; enabled: boolean }[];
  business: { id: string; canReply: boolean; isEnabled: boolean; updatedAt: string }[];
  chats: ChatRow[];
}

const MODE_LABEL = { DEFAULT: 'Standart', ON: 'Doim javob beradi', OFF: "O'chirilgan" } as const;
const time = (s: string | null) => (s ? new Date(s).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—');

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-primary' : 'bg-surface-4'
      }`}
    >
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${checked ? 'left-5' : 'left-0.5'}`} />
    </button>
  );
}

function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-fg">{title}</p>
        {hint && <div className="text-xs text-muted mt-0.5">{hint}</div>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

export default function AiAgentManager() {
  const [data, setData] = useState<AgentData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    fetchJson<AgentData & { error?: string }>('/api/ai-agent').then(({ ok, data }) => {
      if (!ok) return setError(data.error || "Ma'lumotni olib bo'lmadi");
      setData(data);
      setInstructions(data.settings.aiInstructions || '');
    });
  }, []);
  useEffect(load, [load]);

  async function patch(change: Partial<Settings>) {
    const r = await sendJson<{ settings: Settings }>('/api/ai-agent', 'PATCH', change);
    if (!r.ok) return setError(r.error);
    setError('');
    setData((d) => (d ? { ...d, settings: r.data.settings } : d));
  }

  async function saveInstructions() {
    setSaving(true);
    await patch({ aiInstructions: instructions });
    setSaving(false);
    setNotice("Ko'rsatma saqlandi.");
  }

  async function refreshWebhook() {
    setRefreshing(true);
    const r = await sendJson('/api/ai-agent', 'POST', { action: 'refresh_webhook' });
    setRefreshing(false);
    if (!r.ok) return setError(r.error);
    setError('');
    setNotice('Bot yangilandi: endi shaxsiy yozishmalar ham keladi.');
  }

  async function chatPatch(id: string, change: { mode?: ChatRow['mode']; pauseMinutes?: number }) {
    const r = await sendJson(`/api/ai-agent/chats/${id}`, 'PATCH', change);
    if (!r.ok) return setError(r.error);
    setError('');
    load();
  }

  if (!data) {
    return error ? (
      <p role="alert" className="text-danger-ink text-sm">{error}</p>
    ) : (
      <div className="flex items-center gap-2 text-muted text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
      </div>
    );
  }

  const s = data.settings;
  const biz = data.business.find((b) => b.isEnabled) || data.business[0];
  const social = (ch: string) => data.socials.find((x) => x.channel === ch);
  const upgrade = (
    <Link href="/dashboard/settings/plan" className="text-primary-ink font-semibold hover:underline">
      Tarifni oshirish
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI agent"
        description="AI qaysi chatlarga sizning nomingizdan javob berishini boshqaring."
        icon={<Bot className="w-5 h-5" />}
        actions={
          <Button
            variant={s.aiAgentPaused ? 'success' : 'danger'}
            icon={s.aiAgentPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            onClick={() => patch({ aiAgentPaused: !s.aiAgentPaused })}
          >
            {s.aiAgentPaused ? 'Qayta yoqish' : "Hammasini to'xtatish"}
          </Button>
        }
      />

      {s.aiAgentPaused && (
        <p className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
          AI agent hamma kanalda to&apos;xtatilgan. Xabarlar saqlanadi, lekin javob yuborilmaydi.
        </p>
      )}
      {error && <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</p>}
      {notice && <p role="status" className="p-3 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm">{notice}</p>}

      <Card>
        <h2 className="text-base font-semibold text-fg">Kanallar</h2>
        <p className="text-xs text-muted mt-0.5">Tarif: {data.plan.name}</p>
        <div className="divide-y divide-border-subtle mt-2">
          <Row
            title="Telegram bot (shaxsiy yozishma)"
            hint={
              data.botUsername ? (
                <>@{data.botUsername} ga yozgan mijozlarga javob beradi.</>
              ) : (
                <>Avval <Link href="/dashboard/settings" className="text-primary-ink hover:underline">Sozlamalarda</Link> markaz botini ulang.</>
              )
            }
          >
            {!data.plan.aiAgent && upgrade}
            <Toggle
              label="Telegram bot"
              checked={s.aiReplyTelegram}
              disabled={!data.botUsername || (!data.plan.aiAgent && !s.aiReplyTelegram)}
              onChange={(v) => patch({ aiReplyTelegram: v })}
            />
          </Row>

          <Row
            title="Telegram guruhlar"
            hint={
              <>
                Botni guruhga qo&apos;shing. «Faqat murojaat»: @bot deb yozilsa yoki botga javob qaytarilsa.
                «Hamma xabar» uchun BotFather&apos;da /setprivacy → Disable qiling.
              </>
            }
          >
            {!data.plan.aiAllChats && upgrade}
            <select
              aria-label="Guruh rejimi"
              value={s.aiGroupMode}
              disabled={!data.botUsername}
              onChange={(e) => patch({ aiGroupMode: e.target.value as Settings['aiGroupMode'] })}
              className="px-3 py-2 rounded-xl border border-border bg-surface text-sm"
            >
              <option value="OFF">O&apos;chirilgan</option>
              <option value="MENTION" disabled={!data.plan.aiAllChats}>Faqat murojaat</option>
              <option value="ALL" disabled={!data.plan.aiAllChats}>Hamma xabar</option>
            </select>
          </Row>

          <Row
            title="Shaxsiy Telegram yozishmalari (Business)"
            hint={
              <>
                {biz ? (
                  <Badge tone={biz.isEnabled && biz.canReply ? 'success' : 'warning'}>
                    {biz.isEnabled ? (biz.canReply ? 'Ulangan' : "Javob berish ruxsati yo'q") : 'Uzilgan'}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Ulanmagan</Badge>
                )}
                <ol className="list-decimal pl-4 mt-2 space-y-0.5">
                  <li>BotFather → botingiz → Bot Settings → Business Mode → Turn on.</li>
                  <li>Pastdagi «Botni yangilash» tugmasini bir marta bosing.</li>
                  <li>
                    Telegram (Premium kerak) → Sozlamalar → Telegram Business → Chatbotlar → @{data.botUsername || 'bot'} ni
                    qo&apos;shing va «javob berish» ruxsatini yoqing.
                  </li>
                </ol>
                <p className="mt-1">Siz o&apos;zingiz yozsangiz, AI shu chatda {s.aiOwnerPauseMin} daqiqa jim turadi.</p>
              </>
            }
          >
            {!data.plan.aiAllChats && upgrade}
            <Toggle
              label="Shaxsiy yozishmalar"
              checked={s.aiReplyBusiness}
              disabled={!data.plan.aiAllChats && !s.aiReplyBusiness}
              onChange={(v) => patch({ aiReplyBusiness: v })}
            />
          </Row>
          {s.aiReplyBusiness && (
            <div className="py-3 flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                Qaysi chatlar:
                <select
                  value={s.aiBusinessScope}
                  onChange={(e) => patch({ aiBusinessScope: e.target.value as Settings['aiBusinessScope'] })}
                  className="px-3 py-2 rounded-xl border border-border bg-surface text-sm"
                >
                  <option value="SELECTED">Faqat men tanlaganlar</option>
                  <option value="ALL">Hammasi (o&apos;chirilganlardan tashqari)</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                Pauza (daqiqa):
                <input
                  type="number"
                  min={0}
                  max={1440}
                  defaultValue={s.aiOwnerPauseMin}
                  onBlur={(e) => patch({ aiOwnerPauseMin: Number(e.target.value) })}
                  className="w-20 px-3 py-2 rounded-xl border border-border bg-surface text-sm"
                />
              </label>
              <Button size="sm" variant="secondary" loading={refreshing} icon={<RefreshCw className="w-4 h-4" />} onClick={refreshWebhook}>
                Botni yangilash
              </Button>
            </div>
          )}

          {(['INSTAGRAM', 'FACEBOOK'] as const).map((ch) => {
            const c = social(ch);
            return (
              <Row
                key={ch}
                title={data.sources[ch]?.label || ch}
                hint={<Link href="/dashboard/settings" className="text-primary-ink hover:underline">Sozlamalarda ulash</Link>}
              >
                <Badge tone={c?.enabled ? 'success' : 'neutral'}>{c ? (c.enabled ? 'Ulangan' : "O'chirilgan") : 'Ulanmagan'}</Badge>
              </Row>
            );
          })}

          <Row title="AI qo'ng'iroq markazi" hint="Qo'ng'iroqlarga ovozli AI javob berishi. Ulash uchun joy tayyor, provayder tanlangach yoqiladi.">
            <Badge tone="info">
              <Phone className="w-3 h-3" /> Tez orada
            </Badge>
          </Row>
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-fg">Bosh admin ko&apos;rsatmasi</h2>
        <p className="text-xs text-muted mt-0.5">
          AI hamma kanalda shunga amal qiladi. Masalan: «Chegirma va’da qilma», «Javob oxirida telefonimizni yoz».
        </p>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          maxLength={2000}
          rows={4}
          className="mt-3 w-full px-3 py-2 rounded-xl border border-border bg-surface text-sm"
        />
        <Button className="mt-2" size="sm" loading={saving} icon={<Save className="w-4 h-4" />} onClick={saveInstructions}>
          Saqlash
        </Button>
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-fg">Chatlar ({data.chats.length})</h2>
        <p className="text-xs text-muted mt-0.5">
          AI ko&apos;rgan chatlar. Har biriga alohida: doim javob berish, o&apos;chirish yoki vaqtincha pauza.
        </p>
        {data.chats.length === 0 ? (
          <p className="text-sm text-muted mt-3">Hali chat yo&apos;q. Kanal yoqilib, birinchi xabar kelgach shu yerda ko&apos;rinadi.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border-subtle">
            {data.chats.map((c) => {
              const paused = c.pausedUntil && new Date(c.pausedUntil) > new Date();
              return (
                <li key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    <b className="text-fg">{c.title || c.chatId}</b>
                    <span className="text-xs text-muted">
                      {' '}
                      · {data.sources[c.source]?.label || c.source} · {time(c.lastMessageAt)}
                      {paused ? ` · pauza ${time(c.pausedUntil)} gacha` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <select
                      aria-label="Chat rejimi"
                      value={c.mode}
                      onChange={(e) => chatPatch(c.id, { mode: e.target.value as ChatRow['mode'] })}
                      className="px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
                    >
                      {(Object.keys(MODE_LABEL) as ChatRow['mode'][]).map((m) => (
                        <option key={m} value={m}>
                          {MODE_LABEL[m]}
                        </option>
                      ))}
                    </select>
                    {paused ? (
                      <Button size="sm" variant="secondary" onClick={() => chatPatch(c.id, { pauseMinutes: 0 })}>
                        Davom ettirish
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => chatPatch(c.id, { pauseMinutes: 60 })}>
                        1 soat pauza
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
