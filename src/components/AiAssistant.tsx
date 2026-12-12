'use client';

import { useState } from 'react';
import type { Role } from '@prisma/client';
import {
  Bot,
  CheckCircle2,
  Loader2,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { ProposedAiAction } from '@/lib/ai';

interface GroupOpt {
  id: string;
  name: string;
  courseName: string;
}

interface AiMessage {
  role: 'user' | 'model';
  text: string;
  proposedAction?: ProposedAiAction | null;
  executedMsg?: string;
}

const QUICK_PROMPTS: Partial<Record<Role, string[]>> = {
  ADMIN: [
    'Shu oylik moliyaviy holatni tahlil qilib ber',
    "Ertaga soat 10:00 da majlis haqida direktor buyrug'i yoz",
    'Qarzdorlarga muloyim eslatma matni yozib ber',
  ],
  MANAGER: [
    'Shu oylik moliya va guruhlar holatini tahlil qil',
    "Xodimlarga intizom bo'yicha buyruq tayyorla",
  ],
  ACCOUNTANT: [
    'Shu oylik kirim, chiqim va qarzdorlarni tahlil qil',
    "Qarzdor ota-onalarga to'lov eslatmasi matnini yoz",
  ],
  TEACHER: [
    'Ingliz tili Present Simple mavzusida 5 ta test savoli tuzib ber',
    'Matematika kvadrat tenglamalar mavzusida 5 ta test tuz',
    "Guruhlarim holati bo'yicha qisqacha ma'lumot ber",
  ],
  MARKETER: [
    'Lidlar konversiyasini tahlil qilib ber',
    'Instagram uchun yangi kurs reklama matni yoz',
  ],
  RECEPTION: [
    "Yangi lidlarga qo'ng'iroq qilish skripti yozib ber",
    'Qarzdor oquvchilarga eslatma matni tayyorla',
  ],
};

export default function AiAssistant({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [executingIdx, setExecutingIdx] = useState<number | null>(null);
  const [groups, setGroups] = useState<GroupOpt[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: 'model',
      text: "Assalomu alaykum! Men LXCRM AI yordamchiman. Markazingiz ma'lumotlari asosida tahlil qilaman, testlar va buyruqlar tayyorlab beraman.",
    },
  ]);

  const prompts = QUICK_PROMPTS[role] || QUICK_PROMPTS.ADMIN!;

  async function sendPrompt(textToSend: string) {
    const q = textToSend.trim();
    if (!q || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, text: q }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: q,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.groups)) {
        setGroups(data.groups);
        if (data.groups[0]?.id && !selectedGroupId) {
          setSelectedGroupId(data.groups[0].id);
        }
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: data.reply || data.error || 'Javob olinmadi',
          proposedAction: data.proposedAction || null,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'model', text: 'Server bilan aloqa uzildi.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function executeAction(idx: number, action: ProposedAiAction) {
    setExecutingIdx(idx);
    try {
      const payloadAction =
        action.type === 'CREATE_QUIZ'
          ? { ...action, groupId: selectedGroupId || action.groupId }
          : action;

      const res = await fetch('/api/ai/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: payloadAction }),
      });
      const data = await res.json();
      setMessages((prev) =>
        prev.map((m, i) =>
          i === idx
            ? {
                ...m,
                executedMsg: res.ok
                  ? data.message || 'Bajarildi!'
                  : data.error || 'Xatolik',
              }
            : m
        )
      );
    } finally {
      setExecutingIdx(null);
    }
  }

  return (
    <>
      {/* Suzuvchi tugma */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-sm font-bold shadow-lg shadow-blue-600/30 transition cursor-pointer"
      >
        <Sparkles className="w-4 h-4" />
        LXCRM AI
      </button>

      {/* AI Panel */}
      {open && (
        <div className="fixed bottom-20 right-5 z-50 w-[calc(100vw-2.5rem)] sm:w-[420px] h-[560px] max-h-[80vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-fade-in-up">
          <div className="px-4 py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5" />
              <div>
                <p className="text-sm font-bold leading-tight">LXCRM AI Agent</p>
                <p className="text-[11px] text-blue-100">Gemini 2.5 Flash • Aqlli yordamchi</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Tezkor savollar */}
          <div className="px-3 py-2 border-b border-slate-100 flex gap-1.5 overflow-x-auto bg-slate-50">
            {prompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => sendPrompt(p)}
                className="shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-blue-400 hover:text-blue-700 transition cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>

          {/* Xabarlar */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/40">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${
                  m.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-blue-600 text-white rounded-br-sm'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm shadow-sm'
                  }`}
                >
                  {m.text}
                </div>

                {/* Tasdiqlash kartasi (Action Agent) */}
                {m.proposedAction && (
                  <div className="mt-2 w-[92%] p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2 text-xs">
                    <p className="font-bold text-indigo-900">
                      {m.proposedAction.type === 'CREATE_QUIZ'
                        ? `Test tayyor: ${m.proposedAction.title} (${m.proposedAction.questions.length} savol)`
                        : `Buyruq tayyor: ${m.proposedAction.title}`}
                    </p>

                    {m.proposedAction.type === 'CREATE_QUIZ' && groups.length > 0 && (
                      <select
                        value={selectedGroupId}
                        onChange={(e) => setSelectedGroupId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
                      >
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.courseName})
                          </option>
                        ))}
                      </select>
                    )}

                    {m.executedMsg ? (
                      <p className="font-semibold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        {m.executedMsg}
                      </p>
                    ) : (
                      <button
                        type="button"
                        disabled={executingIdx === idx}
                        onClick={() => executeAction(idx, m.proposedAction!)}
                        className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {executingIdx === idx ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Tasdiqlash va Bazaga Saqlash
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                AI o&apos;ylamoqda...
              </div>
            )}
          </div>

          {/* Kiritish */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="p-2.5 border-t border-slate-100 bg-white flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="AI ga savol yoki topshiriq yozing..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={loading}
              className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
