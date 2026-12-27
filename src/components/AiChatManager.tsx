'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Send, Sparkles, Trash2, CalendarDays, Save, Megaphone } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { KIND_LABELS, weekRange, type ContentKind } from '@/lib/content-core';
import { PageTitle } from '@/components/ui/PageHeader';

type Post = {
  id: string;
  kind: ContentKind;
  brief: string;
  text: string;
  imageId: string | null;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED';
  scheduledAt: string | null;
  publishedAt: string | null;
  error: string | null;
  createdAt: string;
};
type Settings = { telegramChannelId: string | null; telegramBotReady: boolean; instagramConnected: boolean };
type Msg = { kind: 'ok' | 'error'; text: string } | null;
type ChatLine = { role: 'me' | 'ai'; text: string };

const STATUS_UZ: Record<Post['status'], string> = {
  DRAFT: 'Qoralama',
  SCHEDULED: 'Rejalashtirilgan',
  PUBLISHING: 'Joylanmoqda…',
  PUBLISHED: 'Joylandi',
  FAILED: 'Xato',
};
const STATUS_STYLE: Record<Post['status'], string> = {
  DRAFT: 'bg-surface-3 text-fg-2',
  SCHEDULED: 'bg-warning-soft text-warning-ink',
  PUBLISHING: 'bg-primary-soft text-primary-ink',
  PUBLISHED: 'bg-success-soft text-success-ink',
  FAILED: 'bg-danger-soft text-danger-ink',
};
const DAY_UZ = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

/** Toshkent vaqti bo'yicha sana (YYYY-MM-DD) va vaqt (HH:mm) */
const tkDate = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tashkent' });
const tkTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('sv-SE', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
const todayTk = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tashkent' });

export default function AiChatManager() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [kind, setKind] = useState<ContentKind>('INSTAGRAM_POST');
  const [brief, setBrief] = useState('');
  const [withImage, setWithImage] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [thread, setThread] = useState<ChatLine[]>([
    {
      role: 'ai',
      text: 'Salom! Qaysi kanal uchun post kerak? Mavzuni yozing, men qoralama tayyorlayman. Siz tugmani bosmaguningizcha hech narsa joylanmaydi.',
    },
  ]);
  const [week, setWeek] = useState(todayTk());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [schedule, setSchedule] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<Post | null>(null);
  const [removing, setRemoving] = useState<Post | null>(null);
  const [channelInput, setChannelInput] = useState('');

  async function load() {
    const res = await fetchJson<{ posts: Post[]; settings: Settings }>('/api/ai-chat/posts');
    if (res.ok) {
      setPosts(res.data.posts);
      setSettings(res.data.settings);
      setChannelInput((v) => v || res.data.settings.telegramChannelId || '');
    }
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ posts: Post[]; settings: Settings }>('/api/ai-chat/posts').then(({ ok, data }) => {
      if (ignore || !ok) return;
      setPosts(data.posts);
      setSettings(data.settings);
      setChannelInput(data.settings.telegramChannelId || '');
    });
    return () => {
      ignore = true;
    };
  }, []);

  const range = useMemo(() => weekRange(week), [week]);
  const byDay = useMemo(() => {
    const map: Record<string, Post[]> = {};
    for (const p of posts) {
      const when = p.publishedAt ?? p.scheduledAt;
      if (!when) continue;
      (map[tkDate(when)] ||= []).push(p);
    }
    return map;
  }, [posts]);

  function shift(days: number) {
    const d = new Date(`${week}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setWeek(d.toISOString().slice(0, 10));
  }

  async function generate() {
    const text = brief.trim();
    if (text.length < 3 || generating) return;
    setThread((t) => [...t, { role: 'me', text: `${KIND_LABELS[kind]}: ${text}` }]);
    setBrief('');
    setGenerating(true);
    setMsg(null);
    const { ok, data, error } = await sendJson<{ post?: Post; imageNote?: string | null }>(
      '/api/ai-chat/posts',
      'POST',
      { kind, brief: text, withImage }
    );
    setGenerating(false);
    if (!ok || !data.post) {
      setThread((t) => [...t, { role: 'ai', text: `Xato: ${error || "Qoralama yaratib bo'lmadi"}` }]);
      return;
    }
    const created = data.post;
    setPosts((list) => [created, ...list]);
    setThread((t) => [
      ...t,
      { role: 'ai', text: `Qoralama tayyor (${KIND_LABELS[kind]}). Pastdagi kartada ko'rib chiqing. ${data.imageNote ?? ''}`.trim() },
    ]);
  }

  async function saveText(post: Post) {
    const text = drafts[post.id];
    if (text === undefined || text === post.text) return;
    setBusyId(post.id);
    const { ok, error } = await sendJson(`/api/ai-chat/posts/${post.id}`, 'PATCH', { text });
    setBusyId(null);
    if (!ok) return setMsg({ kind: 'error', text: error });
    setDrafts((d) => {
      const next = { ...d };
      delete next[post.id];
      return next;
    });
    setMsg({ kind: 'ok', text: 'Matn saqlandi.' });
    load();
  }

  async function scheduleIt(post: Post) {
    const when = schedule[post.id];
    if (!when) return setMsg({ kind: 'error', text: 'Vaqtni tanlang (Toshkent vaqti).' });
    setBusyId(post.id);
    const { ok, error } = await sendJson(`/api/ai-chat/posts/${post.id}`, 'PATCH', { scheduledAt: when });
    setBusyId(null);
    if (!ok) return setMsg({ kind: 'error', text: error });
    setMsg({ kind: 'ok', text: `Rejalashtirildi: ${when.replace('T', ' ')} (Toshkent).` });
    load();
  }

  async function unschedule(post: Post) {
    setBusyId(post.id);
    const { ok, error } = await sendJson(`/api/ai-chat/posts/${post.id}`, 'PATCH', { unschedule: true });
    setBusyId(null);
    if (!ok) return setMsg({ kind: 'error', text: error });
    load();
  }

  async function confirmPublish(): Promise<string | void> {
    if (!publishing) return;
    const res = await sendJson(`/api/ai-chat/posts/${publishing.id}/publish`, 'POST');
    load();
    if (!res.ok) return res.error || "Joylab bo'lmadi";
    setPublishing(null);
    setMsg({ kind: 'ok', text: 'Post joylandi.' });
  }

  async function confirmRemove(): Promise<string | void> {
    if (!removing) return;
    const res = await sendJson(`/api/ai-chat/posts/${removing.id}`, 'DELETE');
    if (!res.ok) return res.error || "O'chirib bo'lmadi";
    setRemoving(null);
    load();
  }

  async function saveChannel() {
    const { ok, error } = await sendJson('/api/ai-chat/settings', 'PATCH', { telegramChannelId: channelInput.trim() });
    if (!ok) return setMsg({ kind: 'error', text: error });
    setMsg({ kind: 'ok', text: 'Telegram kanal ID saqlandi.' });
    load();
  }

  const listed = posts.slice(0, 60);

  return (
    <div className="space-y-6">
      <PageTitle
        icon={<Sparkles />}
        title="AI chat"
        description={
          <>
            AI post matnini va rasmini yozadi. Hech narsa o&apos;zi joylanmaydi: siz ko&apos;rib chiqib
            &quot;Hozir joylash&quot; yoki rejalashtirish tugmasini bossangizgina chiqadi.
          </>
        }
      />

      {msg && (
        <div className={`rounded-xl px-4 py-3 text-sm ${msg.kind === 'ok' ? 'bg-success-soft text-success-ink' : 'bg-danger-soft text-danger-ink'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-surface rounded-2xl border border-border p-5 flex flex-col">
          <h2 className="font-semibold text-fg mb-3">Suhbat</h2>
          <div className="flex-1 space-y-3 max-h-[360px] overflow-y-auto pr-1 mb-4">
            {thread.map((line, i) => (
              <div key={i} className={`flex ${line.role === 'me' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                    line.role === 'me' ? 'bg-info text-white' : 'bg-surface-3 text-fg'
                  }`}
                >
                  {line.text}
                </div>
              </div>
            ))}
            {generating && (
              <p className="text-sm text-muted flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> AI yozmoqda…
              </p>
            )}
          </div>
          <div className="space-y-3 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABELS) as ContentKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    if (k !== 'TELEGRAM') setWithImage(true);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                    kind === k ? 'bg-info text-white border-info' : 'border-border text-fg-2 hover:bg-surface-2'
                  }`}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <textarea aria-label="Post mavzusi"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={3}
              placeholder="Masalan: yangi Python guruhi ochildi, 2 hafta bepul sinov darsi. Samimiy yozing."
              className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-info"
            />
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-fg-2">
                <input type="checkbox" checked={withImage} onChange={(e) => setWithImage(e.target.checked)} />
                Rasm ham yaratilsin
              </label>
              <button
                type="button"
                onClick={generate}
                disabled={generating || brief.trim().length < 3}
                className="px-5 py-2.5 rounded-xl bg-info hover:bg-info-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Qoralama yaratish
              </button>
            </div>
          </div>
        </section>

        <section className="space-y-6">
          <div className="bg-surface rounded-2xl border border-border p-5 space-y-3">
            <h2 className="font-semibold text-fg flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-primary-ink" /> Kanallar
            </h2>
            <div className="flex flex-col sm:flex-row gap-2">
              <input aria-label="Telegram kanal"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Telegram kanal: @kanal_nomi yoki -100..."
                className="flex-1 rounded-xl border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-info"
              />
              <button
                type="button"
                onClick={saveChannel}
                className="px-4 py-2 rounded-xl border border-border text-sm font-medium text-fg-2 hover:bg-surface-2 cursor-pointer"
              >
                Saqlash
              </button>
            </div>
            <ul className="text-xs text-muted space-y-1">
              <li>
                {settings?.telegramBotReady
                  ? "Markaz boti ulangan. Botni kanalga admin qilib qo'shing (post yozish huquqi bilan)."
                  : 'Markaz Telegram boti ulanmagan (Sozlamalar sahifasida).'}
              </li>
              <li>
                {settings?.instagramConnected
                  ? 'Instagram ulangan.'
                  : "Instagram ulanmagan. Sozlamalar → Ijtimoiy tarmoqlar bo'limida Instagram biznes hisobini ulang."}
              </li>
            </ul>
          </div>

          <div className="bg-surface rounded-2xl border border-border p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-fg flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-primary-ink" /> Haftalik reja
              </h2>
              <div className="flex items-center gap-1 text-sm">
                <button type="button" onClick={() => shift(-7)} className="px-2 py-1 rounded-lg hover:bg-surface-3 cursor-pointer">
                  ‹
                </button>
                <span className="text-fg-2 min-w-[140px] text-center">
                  {range.from} — {range.to.slice(5)}
                </span>
                <button type="button" onClick={() => shift(7)} className="px-2 py-1 rounded-lg hover:bg-surface-3 cursor-pointer">
                  ›
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {range.days.map((day, i) => (
                <div key={day} className="min-h-[110px] rounded-xl bg-surface-2 p-1.5">
                  <p className={`text-[11px] font-semibold ${day === todayTk() ? 'text-info-ink' : 'text-muted'}`}>
                    {DAY_UZ[i]} {day.slice(8)}
                  </p>
                  <div className="mt-1 space-y-1">
                    {(byDay[day] ?? []).map((p) => (
                      <div key={p.id} className="rounded-md bg-surface border border-border px-1.5 py-1 text-[10px] leading-tight">
                        <span className={`inline-block rounded px-1 ${STATUS_STYLE[p.status]}`}>{STATUS_UZ[p.status]}</span>
                        <p className="text-fg-2 mt-0.5 truncate">{KIND_LABELS[p.kind]}</p>
                        <p className="text-muted">{tkTime(p.publishedAt ?? p.scheduledAt ?? p.createdAt)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="space-y-4">
        <h2 className="font-semibold text-fg">Postlar</h2>
        {listed.length === 0 && <p className="text-sm text-muted">Hali post yo&apos;q. Yuqorida suhbat orqali yarating.</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {listed.map((post) => {
            const editable = post.status === 'DRAFT' || post.status === 'SCHEDULED' || post.status === 'FAILED';
            const text = drafts[post.id] ?? post.text;
            const dirty = text !== post.text;
            const busy = busyId === post.id;
            return (
              <article key={post.id} className="bg-surface rounded-2xl border border-border overflow-hidden flex flex-col">
                {post.imageId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/ai-chat/images/${post.imageId}`} alt="" className="w-full max-h-72 object-cover bg-surface-3" />
                ) : (
                  <div className="h-16 bg-surface-2 flex items-center justify-center text-xs text-muted">Rasmsiz</div>
                )}
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-fg-2">{KIND_LABELS[post.kind]}</span>
                    <span className={`text-[11px] rounded-full px-2 py-0.5 ${STATUS_STYLE[post.status]}`}>{STATUS_UZ[post.status]}</span>
                  </div>
                  {editable ? (
                    <textarea aria-label="Post matni"
                      value={text}
                      onChange={(e) => setDrafts((d) => ({ ...d, [post.id]: e.target.value }))}
                      rows={5}
                      className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-info"
                    />
                  ) : (
                    <p className="text-sm text-fg-2 whitespace-pre-wrap">{post.text}</p>
                  )}
                  {post.status === 'FAILED' && post.error && <p className="text-xs text-danger-ink">Xato: {post.error}</p>}
                  {post.status === 'SCHEDULED' && post.scheduledAt && (
                    <p className="text-xs text-warning-ink">
                      Joylanish vaqti: {tkDate(post.scheduledAt)} {tkTime(post.scheduledAt)} (Toshkent). Avtomatik joylash
                      kuniga bir marta, 09:00 da ishlaydi: post shu vaqtdan keyingi birinchi ishga tushishda chiqadi.
                    </p>
                  )}
                  {post.status === 'PUBLISHED' && post.publishedAt && (
                    <p className="text-xs text-success-ink">
                      Joylandi: {tkDate(post.publishedAt)} {tkTime(post.publishedAt)}
                    </p>
                  )}

                  {editable && (
                    <>
                      <div className="flex flex-wrap gap-2">
                        {dirty && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => saveText(post)}
                            className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-fg-2 hover:bg-surface-2 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" /> Matnni saqlash
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPublishing(post)}
                          className="px-3 py-1.5 rounded-lg bg-info hover:bg-info-hover text-white text-xs font-semibold cursor-pointer"
                        >
                          Hozir joylash
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRemoving(post)}
                          className="px-3 py-1.5 rounded-lg border border-danger-line text-danger-ink text-xs font-medium hover:bg-danger-soft inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> O&apos;chirish
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                        <input aria-label="Joylash vaqti"
                          type="datetime-local"
                          value={schedule[post.id] ?? ''}
                          onChange={(e) => setSchedule((s) => ({ ...s, [post.id]: e.target.value }))}
                          className="rounded-lg border border-border px-2 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => scheduleIt(post)}
                          className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-fg-2 hover:bg-surface-2 cursor-pointer"
                        >
                          Rejalashtirish
                        </button>
                        {post.status === 'SCHEDULED' && (
                          <button type="button" disabled={busy} onClick={() => unschedule(post)} className="text-xs text-muted hover:underline cursor-pointer">
                            Rejani bekor qilish
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={!!publishing}
        title="Postni hozir joylaymizmi?"
        message={
          publishing ? (
            <>
              <span className="font-medium">{KIND_LABELS[publishing.kind]}</span> kanaliga darhol joylanadi.
              <span className="block mt-2 text-muted text-xs whitespace-pre-wrap">{publishing.text.slice(0, 240)}</span>
            </>
          ) : (
            ''
          )
        }
        confirmLabel="Ha, joylash"
        onClose={() => setPublishing(null)}
        onConfirm={confirmPublish}
      />
      <ConfirmDialog
        open={!!removing}
        title="Qoralamani o'chiraymi?"
        message="Bu qoralama butunlay o'chiriladi."
        confirmLabel="O'chirish"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
      />
    </div>
  );
}
