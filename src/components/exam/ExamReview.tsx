'use client';

import { CheckCircle2, CircleDashed, MinusCircle, XCircle } from 'lucide-react';
import type { AnswerValue, BlankSegment, QuestionStatus } from '@/lib/exam';

export interface ReviewQuestionView {
  id: string;
  kind: string;
  text: string;
  points: number;
  hasImage: boolean;
  options?: { id: string; text: string }[];
  segments?: BlankSegment[];
  blankCount?: number;
  lefts?: { id: string; text: string }[];
  rights?: { id: string; text: string }[];
  answer: AnswerValue;
  earned?: number;
  status?: QuestionStatus;
  correct?: {
    options?: string[];
    answer?: boolean;
    accepted?: string[];
    blanks?: string[][];
    pairs?: { left: string; right: string }[];
  };
  explanation?: string | null;
}

export interface ReviewPayload {
  attempt: {
    id: string;
    attemptNo: number;
    status: string;
    startedAt: string;
    submittedAt: string | null;
    autoFinished: boolean;
    score: number | null;
    maxScore: number | null;
    percent: number | null;
    passed: boolean | null;
  };
  title: string;
  showScore: boolean;
  showAnswers: boolean;
  passPercent: number | null;
  correctCount: number | null;
  totalCount: number | null;
  sections: { id: string | null; kind: string; title: string | null; questions: ReviewQuestionView[] }[];
}

export const KIND_LABELS: Record<string, string> = {
  SINGLE: 'Bitta javob',
  MULTIPLE: 'Bir nechta javob',
  TRUE_FALSE: "To'g'ri / Noto'g'ri",
  SHORT: 'Qisqa javob',
  FILL_BLANK: "Bo'sh joyni to'ldirish",
  MATCHING: 'Moslashtirish',
};

export const SECTION_LABELS: Record<string, string> = {
  PLAIN: "Oddiy bo'lim",
  LISTENING: 'Listening (tinglash)',
  READING: "Reading (o'qish)",
};

export function fmtNum(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function fmtDateTime(v: string | null | undefined) {
  if (!v) return '—';
  const d = new Date(v);
  return d.toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function StatusBadge({ status, earned, points }: { status?: QuestionStatus; earned?: number; points: number }) {
  if (!status) return <span className="text-[11px] text-slate-400">{points} ball</span>;
  const map = {
    CORRECT: { cls: 'bg-emerald-100 text-emerald-800', icon: CheckCircle2, label: "To'g'ri" },
    PARTIAL: { cls: 'bg-amber-100 text-amber-800', icon: MinusCircle, label: 'Qisman' },
    WRONG: { cls: 'bg-rose-100 text-rose-800', icon: XCircle, label: "Noto'g'ri" },
    UNANSWERED: { cls: 'bg-slate-100 text-slate-600', icon: CircleDashed, label: 'Javob berilmagan' },
  }[status];
  const Icon = map.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${map.cls}`}>
      <Icon className="w-3.5 h-3.5" />
      {map.label} · {fmtNum(earned ?? 0)}/{points}
    </span>
  );
}

function answerText(q: ReviewQuestionView): string {
  const a = q.answer;
  if (a === null || a === undefined) return '—';
  switch (q.kind) {
    case 'SINGLE':
      return q.options?.find((o) => o.id === a)?.text ?? '—';
    case 'MULTIPLE':
      return Array.isArray(a) ? a.map((id) => q.options?.find((o) => o.id === id)?.text ?? id).join(', ') || '—' : '—';
    case 'TRUE_FALSE':
      return a === true ? "To'g'ri" : a === false ? "Noto'g'ri" : '—';
    case 'SHORT':
      return String(a);
    case 'FILL_BLANK':
      return Array.isArray(a) ? a.map((x, i) => `${i + 1}) ${x || '—'}`).join('   ') : '—';
    default:
      return '';
  }
}

function QuestionBody({ q }: { q: ReviewQuestionView }) {
  if (q.kind === 'FILL_BLANK' && q.segments) {
    return (
      <p className="text-sm text-slate-800 leading-7">
        {q.segments.map((seg, i) =>
          typeof seg === 'string' ? (
            <span key={i} className="whitespace-pre-line">{seg}</span>
          ) : (
            <span key={i} className="inline-block min-w-12 px-2 mx-0.5 border-b-2 border-indigo-300 text-indigo-700 font-semibold">
              {seg.blank + 1}
            </span>
          ),
        )}
      </p>
    );
  }
  return <p className="text-sm font-semibold text-slate-800 whitespace-pre-line">{q.text}</p>;
}

export function QuestionImage({ id }: { id: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/files/quiz-image/${id}`}
      alt="Savol rasmi"
      className="max-h-72 rounded-xl border border-slate-200 bg-white object-contain"
    />
  );
}

export default function ExamReview({ review }: { review: ReviewPayload }) {
  const at = review.attempt;
  const numbers = new Map(review.sections.flatMap((s) => s.questions).map((q, i) => [q.id, i + 1]));
  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center gap-3">
        {review.showScore ? (
          <>
            <div className="text-2xl font-bold text-slate-900">
              {fmtNum(at.score)} <span className="text-base text-slate-400">/ {fmtNum(at.maxScore)} ball</span>
            </div>
            <span className="px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-sm font-bold">{fmtNum(at.percent)}%</span>
            {at.passed !== null && (
              <span
                className={`px-3 py-1 rounded-full text-sm font-bold ${
                  at.passed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                }`}
              >
                {at.passed ? "O'tdi" : "O'tmadi"}
                {review.passPercent !== null ? ` (chegara ${review.passPercent}%)` : ''}
              </span>
            )}
            {review.correctCount !== null && (
              <span className="text-xs text-slate-500">
                To&apos;liq to&apos;g&apos;ri: {review.correctCount}/{review.totalCount}
              </span>
            )}
          </>
        ) : (
          <div className="text-sm font-semibold text-slate-700">
            Test topshirildi. Natijani ustoz e&apos;lon qiladi.
          </div>
        )}
        <span className="ml-auto text-xs text-slate-400">
          {at.attemptNo}-urinish · {fmtDateTime(at.submittedAt)}
          {at.autoFinished ? ' · vaqt tugagach avtomatik yakunlangan' : ''}
        </span>
      </div>

      {review.sections.map((s) => (
        <div key={s.id ?? 'none'} className="space-y-3">
          {s.title || s.id ? (
            <h3 className="text-sm font-bold text-slate-700">
              {s.title || SECTION_LABELS[s.kind] || "Bo'lim"}
            </h3>
          ) : null}
          {s.questions.map((q) => {
            const n = numbers.get(q.id);
            const correctOpts = new Set(q.correct?.options ?? []);
            const picked = new Set(
              q.kind === 'SINGLE' && typeof q.answer === 'string'
                ? [q.answer]
                : q.kind === 'MULTIPLE' && Array.isArray(q.answer)
                  ? (q.answer as string[])
                  : [],
            );
            return (
              <div key={q.id} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-500">
                    {n}-savol · {KIND_LABELS[q.kind] ?? q.kind}
                  </span>
                  <StatusBadge status={q.status} earned={q.earned} points={q.points} />
                </div>
                <QuestionBody q={q} />
                {q.hasImage && <QuestionImage id={q.id} />}

                {(q.kind === 'SINGLE' || q.kind === 'MULTIPLE') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {q.options?.map((o) => {
                      const isPicked = picked.has(o.id);
                      const isCorrect = correctOpts.has(o.id);
                      const cls =
                        q.correct && isCorrect
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                          : isPicked && q.correct
                            ? 'border-rose-300 bg-rose-50 text-rose-900'
                            : isPicked
                              ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                              : 'border-slate-200 text-slate-700';
                      return (
                        <div key={o.id} className={`px-3 py-2 rounded-lg border text-xs ${cls}`}>
                          {isPicked ? '● ' : '○ '}
                          {o.text}
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.kind === 'MATCHING' && (
                  <div className="space-y-1 text-xs">
                    {q.lefts?.map((l) => {
                      const map = (q.answer && typeof q.answer === 'object' && !Array.isArray(q.answer) ? q.answer : {}) as Record<string, string>;
                      const chosen = q.rights?.find((r) => r.id === map[l.id])?.text ?? '—';
                      const right = q.correct?.pairs?.find((p) => p.left === l.text)?.right;
                      return (
                        <div key={l.id} className="flex flex-wrap gap-2">
                          <span className="font-semibold text-slate-800">{l.text}</span>
                          <span className="text-slate-400">→</span>
                          <span className="text-slate-700">{chosen}</span>
                          {right !== undefined && right !== chosen && (
                            <span className="text-emerald-700">(to&apos;g&apos;ri: {right})</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.kind !== 'SINGLE' && q.kind !== 'MULTIPLE' && q.kind !== 'MATCHING' && (
                  <p className="text-xs text-slate-700">
                    <span className="text-slate-500">Javob: </span>
                    <span className="font-semibold">{answerText(q)}</span>
                  </p>
                )}

                {q.correct && q.kind === 'TRUE_FALSE' && (
                  <p className="text-xs text-emerald-700">
                    To&apos;g&apos;ri javob: {q.correct.answer ? "To'g'ri" : "Noto'g'ri"}
                  </p>
                )}
                {q.correct && q.kind === 'SHORT' && (
                  <p className="text-xs text-emerald-700">Qabul qilinadi: {q.correct.accepted?.join(' / ')}</p>
                )}
                {q.correct && q.kind === 'FILL_BLANK' && (
                  <p className="text-xs text-emerald-700">
                    To&apos;g&apos;ri: {q.correct.blanks?.map((b, i) => `${i + 1}) ${b.join(' / ')}`).join('   ')}
                  </p>
                )}
                {q.explanation && (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5 whitespace-pre-line">
                    <b>Izoh:</b> {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
