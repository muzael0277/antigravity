'use client';

import { useEffect, useRef, useState } from 'react';
import type { Role } from '@prisma/client';
import {
  Download,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  Users,
  X,
} from 'lucide-react';
import { uz } from '@/i18n/uz';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

interface StaffMember {
  id: string;
  fullName: string;
  role: Role;
}

interface ChatMsg {
  id: string;
  senderId: string;
  recipientId: string | null;
  body: string | null;
  fileName: string | null;
  fileSize: number | null;
  createdAt: string;
  editedAt?: string | null;
  sender: { id: string; fullName: string; role: Role };
}

export default function ChatManager() {
  const [currentUserId, setCurrentUserId] = useState('');
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [peerId, setPeerId] = useState<string>(''); // '' = Umumiy xodimlar chati
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [body, setBody] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [removingMsg, setRemovingMsg] = useState<ChatMsg | null>(null);

  async function saveMessageEdit(m: ChatMsg) {
    setSavingEdit(true);
    const { ok, data, error: err } = await sendJson<{ message?: ChatMsg }>('/api/chat', 'PATCH', {
      id: m.id,
      body: editText,
    });
    setSavingEdit(false);
    if (!ok) {
      setError(err);
      return;
    }
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, body: data?.message?.body ?? editText, editedAt: new Date().toISOString() } : x))
    );
    setEditingMsgId(null);
  }

  async function confirmRemoveMsg() {
    if (!removingMsg) return;
    const { ok, error: err } = await sendJson(`/api/chat?id=${removingMsg.id}`, 'DELETE');
    if (!ok) return err;
    setMessages((prev) => prev.filter((x) => x.id !== removingMsg.id));
  }
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function loadChat(activePeerId = peerId) {
    const q = activePeerId ? `?peerId=${encodeURIComponent(activePeerId)}` : '';
    const { ok, data } = await fetchJson<{
      currentUserId?: string;
      staff?: StaffMember[];
      messages?: ChatMsg[];
    }>(`/api/chat${q}`);
    if (ok) {
      if (data.currentUserId) setCurrentUserId(data.currentUserId);
      setStaff(data.staff || []);
      setMessages(data.messages || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    const q = peerId ? `?peerId=${encodeURIComponent(peerId)}` : '';
    fetchJson<{
      currentUserId?: string;
      staff?: StaffMember[];
      messages?: ChatMsg[];
    }>(`/api/chat${q}`).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) {
        if (data.currentUserId) setCurrentUserId(data.currentUserId);
        setStaff(data.staff || []);
        setMessages(data.messages || []);
      }
      setLoading(false);
    });

    const timer = setInterval(() => {
      fetchJson<{ messages?: ChatMsg[] }>(`/api/chat${q}`).then(({ ok, data }) => {
        if (!ignore && ok) setMessages(data.messages || []);
      });
    }, 5000);

    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [peerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!body.trim() && !selectedFile) return;
    if (selectedFile && selectedFile.size > 5 * 1024 * 1024) {
      setError('Fayl hajmi 5 MB dan oshmasligi kerak');
      return;
    }

    setSending(true);
    try {
      const fd = new FormData();
      if (peerId) fd.append('recipientId', peerId);
      if (body.trim()) fd.append('body', body.trim());
      if (selectedFile) fd.append('file', selectedFile);

      const res = await fetch('/api/chat', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Yuborishda xatolik');
        return;
      }
      setBody('');
      setSelectedFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await loadChat(peerId);
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSending(false);
    }
  }

  const activePeer = staff.find((s) => s.id === peerId);

  return (
    <div className="space-y-4 animate-fade-in-up">
      <PageTitle
        icon={<MessageSquare />}
        title="Ichki xodimlar chati"
        description="Xodimlar bilan tezkor yozishma va kichik (5 MB gacha) fayl almashinuvi."
      />

      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-4 min-h-[520px]">
        {/* Suhbatdoshlar ro'yxati */}
        <div className="border-b md:border-b-0 md:border-r border-border-subtle p-3 space-y-1 bg-surface-2/60">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setPeerId('');
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm font-semibold transition cursor-pointer ${
              peerId === ''
                ? 'bg-primary text-white shadow-sm'
                : 'text-fg-2 hover:bg-surface'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            Umumiy chat
          </button>

          <p className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Xodimlar
          </p>

          {staff.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setLoading(true);
                setPeerId(s.id);
              }}
              className={`w-full flex flex-col px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                peerId === s.id
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-fg-2 hover:bg-surface'
              }`}
            >
              <span className="text-sm font-medium truncate">{s.fullName}</span>
              <span
                className={`text-[11px] ${
                  peerId === s.id ? 'text-blue-100' : 'text-muted'
                }`}
              >
                {uz.roles[s.role]}
              </span>
            </button>
          ))}
        </div>

        {/* Xabarlar oynasi */}
        <div className="md:col-span-3 flex flex-col h-[520px]">
          <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between">
            <div>
              <h2 className="font-bold text-fg text-sm sm:text-base">
                {activePeer ? activePeer.fullName : 'Umumiy xodimlar chati'}
              </h2>
              <p className="text-xs text-muted">
                {activePeer
                  ? uz.roles[activePeer.role]
                  : 'Markazdagi barcha xodimlar ko\'radi'}
              </p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-surface-2/40">
            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 w-2/3 rounded-xl skeleton-shimmer" />
                ))}
              </div>
            ) : messages.length === 0 ? (
              <EmptyState compact title={<>Hali xabarlar yo&apos;q. Birinchi bo&apos;lib yozing!</>} />
            ) : (
              messages.map((m) => {
                const mine = m.senderId === currentUserId;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                        mine
                          ? 'bg-primary text-white rounded-br-sm'
                          : 'bg-surface border border-border text-fg rounded-bl-sm'
                      }`}
                    >
                      {!mine && (
                        <p className="text-[11px] font-semibold text-primary-ink mb-0.5">
                          {m.sender.fullName}
                        </p>
                      )}
                      {editingMsgId === m.id ? (
                        <div className="space-y-2 min-w-[200px]">
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={2}
                            autoFocus
                            aria-label="Xabarni tahrirlash"
                            className="w-full rounded-lg px-2.5 py-1.5 text-sm text-fg bg-surface outline-none"
                          />
                          <div className="flex justify-end gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => setEditingMsgId(null)}
                              className="px-2.5 py-1 rounded-lg bg-primary/40 hover:bg-primary/60 cursor-pointer"
                            >
                              Bekor
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={() => saveMessageEdit(m)}
                              className="px-2.5 py-1 rounded-lg bg-surface text-primary-ink font-semibold disabled:opacity-60 cursor-pointer"
                            >
                              Saqlash
                            </button>
                          </div>
                        </div>
                      ) : (
                        m.body && <p className="whitespace-pre-wrap">{m.body}</p>
                      )}
                      {m.fileName && (
                        <a
                          href={`/api/files/chat/${m.id}`}
                          className={`mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg ${
                            mine
                              ? 'bg-primary/50 text-white hover:bg-primary/70'
                              : 'bg-surface-3 text-primary-ink hover:bg-surface-4'
                          }`}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          {m.fileName}
                          {m.fileSize
                            ? ` (${Math.max(1, Math.round(m.fileSize / 1024))} KB)`
                            : ''}
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                    <span className="text-[10px] text-muted mt-1 px-1 flex items-center gap-2">
                      {new Date(m.createdAt).toLocaleTimeString('uz-UZ', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {m.editedAt && <span>(tahrirlangan)</span>}
                      {mine && editingMsgId !== m.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(m.id);
                              setEditText(m.body || '');
                            }}
                            className="hover:text-primary-ink hover:underline cursor-pointer"
                          >
                            Tahrirlash
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemovingMsg(m)}
                            className="hover:text-danger-ink hover:underline cursor-pointer"
                          >
                            O&apos;chirish
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {error && (
            <div className="mx-4 mt-2 p-2.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-xs">
              {error}
            </div>
          )}

          {selectedFile && (
            <div className="mx-4 mt-2 px-3 py-1.5 rounded-lg bg-primary-soft text-primary-ink text-xs flex items-center justify-between">
              <span className="truncate">
                Biriktirildi: {selectedFile.name} (
                {Math.max(1, Math.round(selectedFile.size / 1024))} KB)
              </span>
              <button aria-label="Faylni olib tashlash"
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileRef.current) fileRef.current.value = '';
                }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-border-subtle flex items-center gap-2 bg-surface"
          >
            <label
              title="Fayl biriktirish (max 5 MB)"
              className="p-2.5 rounded-xl border border-border hover:bg-surface-2 text-muted cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" />
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              />
            </label>
            <input aria-label="Xabar yozing"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Xabar yozing..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-1.5 transition disabled:opacity-60 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Yuborish
            </button>
          </form>
        </div>
      </div>
      <ConfirmDialog
        open={!!removingMsg}
        title="Xabarni o'chirish"
        onClose={() => setRemovingMsg(null)}
        onConfirm={confirmRemoveMsg}
        message="Xabar hamma uchun o'chiriladi. Biriktirilgan fayl ham o'chadi."
      />
    </div>
  );
}
