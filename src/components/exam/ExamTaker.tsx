'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Clock, ExternalLink, Headphones, Loader2, PlayCircle, Send, BookOpen } from 'lucide-react';
import type { Answers, AnswerValue, PaperSection, PaperQuestion } from '@/lib/exam';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ExamReview, { fmtDateTime, fmtNum, KIND_LABELS, QuestionImage, type ReviewPayload } from './ExamReview';

interface AttemptRow {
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
}

interface ExamState {
  studentId: string;
  availability: 'NOT_YET' | 'OPEN' | 'CLOSED';
  exam: {
    id: string;
    title: string;
    description: string | null;
    timeLimitMin: number | null;
    attemptsAllowed: number;
    passPercent: number | null;
    availableFrom: string | null;
    availableTo: string | null;
    showScore: boolean;
    showAnswers: boolean;
    questionCount: number;
    totalPoints: number;
    sectionCount: number;
  };
  attempts: AttemptRow[];
  legacy: { correct: number | null; total: number | null; submittedAt: string | null } | null;
  attemptsUsed: number;
  attemptsLeft: number | null;
  inProgressId: string | null;
  canStart: boolean;
  reason: string | null;
}

interface Paper {
  attemptId: string;
  attemptNo: number;
  title: string;
  description: string | null;
  deadlineAt: string | null;
  serverNow: string;
  remainingSeconds: number | null;
  answers: Answers;
  sections: PaperSection[];
}

/** Qurilma soatiga bog'liq bo'lmagan tugash vaqti: serverdan kelgan qolgan soniyalar asosida */
function localDeadline(remainingSec: number | null): number | null {
  return remainingSec !== null ? Date.now() + remainingSec * 1000 : null;
}

function fmtClock(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function isAnswered(q: PaperQuestion, a: AnswerValue | undefined) {
  if (a === null || a === undefined) return false;
  if (q.kind === 'TRUE_FALSE') return typeof a === 'boolean';
  if (Array.isArray(a)) return a.some((x) => String(x).trim() !== '');
  if (typeof a === 'object') return Object.keys(a).length > 0;
  return String(a).trim() !== '';
}

function looksLikeAudioFile(url: string) {
  return /\.(mp3|m4a|aac|ogg|oga|wav|webm)(\?|#|$)/i.test(url);
}

function SectionHeader({ s }: { s: PaperSection }) {
  if (!s.id) return null;
  return (
    <div className="p-4 rounded-2xl bg-primary-soft/60 border border-primary-line space-y-3">
      <h3 className="font-bold text-primary-ink flex items-center gap-2">
        {s.kind === 'LISTENING' ? <Headphones className="w-4 h-4" /> : s.kind === 'READING' ? <BookOpen className="w-4 h-4" /> : null}
        {s.title || (s.kind === 'LISTENING' ? 'Listening' : s.kind === 'READING' ? 'Reading' : "Bo'lim")}
      </h3>
      {s.kind === 'LISTENING' && (
        <div className="space-y-2">
          {s.hasAudio && <audio controls preload="none" className="w-full" src={`/api/files/quiz-audio/${s.id}`} />}
          {s.audioUrl &&
            (looksLikeAudioFile(s.audioUrl) ? (
              <audio controls preload="none" className="w-full" src={s.audioUrl} />
            ) : (
              <a
                href={s.audioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-ink underline"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Audioni ochish
              </a>
            ))}
        </div>
      )}
      {s.passage && (
        <div className="max-h-80 overflow-y-auto p-3 rounded-xl bg-surface border border-primary-line text-sm text-fg whitespace-pre-line leading-6">
          {s.passage}
        </div>
      )}
    </div>
  );
}

function QuestionInput({
  q,
  value,
  onChange,
}: {
  q: PaperQuestion;
  value: AnswerValue | undefined;
  onChange: (v: AnswerValue) => void;
}) {
  const btn = (active: boolean) =>
    `text-left px-3 py-2 rounded-lg border text-sm transition cursor-pointer ${
      active ? 'border-primary bg-primary-soft text-primary-ink font-semibold' : 'border-border bg-surface hover:bg-surface-2 text-fg-2'
    }`;

  switch (q.kind) {
    case 'SINGLE':
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {q.options?.map((o) => (
            <button key={o.id} type="button" className={btn(value === o.id)} onClick={() => onChange(o.id)}>
              {value === o.id ? '● ' : '○ '}
              {o.text}
            </button>
          ))}
        </div>
      );
    case 'MULTIPLE': {
      const set = new Set(Array.isArray(value) ? (value as string[]) : []);
      return (
        <div className="space-y-1">
          <p className="text-[11px] text-muted">Bir nechta javobni belgilash mumkin</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {q.options?.map((o) => (
              <button
                key={o.id}
                type="button"
                className={btn(set.has(o.id))}
                onClick={() => {
                  const next = new Set(set);
                  if (next.has(o.id)) next.delete(o.id);
                  else next.add(o.id);
                  onChange(Array.from(next));
                }}
              >
                {set.has(o.id) ? '☑ ' : '☐ '}
                {o.text}
              </button>
            ))}
          </div>
        </div>
      );
    }
    case 'TRUE_FALSE':
      return (
        <div className="flex gap-2">
          <button type="button" className={btn(value === true)} onClick={() => onChange(true)}>
            To&apos;g&apos;ri
          </button>
          <button type="button" className={btn(value === false)} onClick={() => onChange(false)}>
            Noto&apos;g&apos;ri
          </button>
        </div>
      );
    case 'SHORT':
      return (
        <input aria-label="Javobingizni yozing"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          maxLength={500}
          placeholder="Javobingizni yozing..."
          className="w-full sm:w-96 px-3 py-2 rounded-lg border border-border text-sm"
        />
      );
    case 'FILL_BLANK': {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      return (
        <p className="text-sm text-fg leading-9">
          {q.segments?.map((seg, i) =>
            typeof seg === 'string' ? (
              <span key={i} className="whitespace-pre-line">{seg}</span>
            ) : (
              <input
                key={i}
                aria-label={`${seg.blank + 1}-bo'sh joy`}
                value={arr[seg.blank] ?? ''}
                maxLength={500}
                onChange={(e) => {
                  const next = Array.from({ length: q.blankCount ?? 0 }, (_, k) => arr[k] ?? '');
                  next[seg.blank] = e.target.value;
                  onChange(next);
                }}
                className="mx-1 w-36 px-2 py-1 rounded-md border border-primary-line bg-primary-soft/40 text-sm"
              />
            ),
          )}
        </p>
      );
    }
    case 'MATCHING': {
      const map = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, string>;
      return (
        <div className="space-y-2">
          {q.lefts?.map((l) => (
            <div key={l.id} className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="sm:w-1/2 text-sm font-semibold text-fg">{l.text}</span>
              <select aria-label={`${l.text}: juftini tanlang`}
                value={map[l.id] ?? ''}
                onChange={(e) => {
                  const next = { ...map };
                  if (e.target.value) next[l.id] = e.target.value;
                  else delete next[l.id];
                  onChange(next);
                }}
                className="sm:w-1/2 px-3 py-2 rounded-lg border border-border text-sm bg-surface"
              >
                <option value="">— tanlang —</option>
                {q.rights?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.text}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      );
    }
    default:
      return null;
  }
}

export default function ExamTaker({
  assignmentId,
  title,
  studentId,
  readOnly,
  onClose,
}: {
  assignmentId: string;
  title: string;
  studentId?: string | null;
  readOnly?: boolean;
  onClose: (changed: boolean) => void;
}) {
  const [state, setState] = useState<ExamState | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [review, setReview] = useState<ReviewPayload | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [saveInfo, setSaveInfo] = useState('');
  const changed = useRef(false);
  const dirty = useRef(false);
  const answersRef = useRef<Answers>({});
  const deadlineRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  const stateUrl = `/api/exams/${assignmentId}/attempts${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`;

  const loadState = useCallback(async () => {
    const { ok, data } = await fetchJson<ExamState & { error?: string }>(stateUrl);
    if (ok) setState(data);
    else setError(data.error || 'Testni yuklab bo\'lmadi');
    setLoading(false);
  }, [stateUrl]);

  useEffect(() => {
    let ignore = false;
    fetchJson<ExamState & { error?: string }>(stateUrl).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setState(data);
      else setError(data.error || "Testni yuklab bo'lmadi");
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [stateUrl]);

  function openPaper(p: Paper) {
    setPaper(p);
    setReview(null);
    setAnswers(p.answers || {});
    answersRef.current = p.answers || {};
    dirty.current = false;
    // Server vaqti bo'yicha tugash vaqti (qurilma soati noto'g'ri bo'lsa ham)
    deadlineRef.current = localDeadline(p.remainingSeconds);
    setRemaining(p.remainingSeconds);
  }

  async function start() {
    setBusy(true);
    setError('');
    const r = await sendJson<Paper>(`/api/exams/${assignmentId}/attempts`, 'POST');
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    changed.current = true;
    openPaper(r.data);
  }

  async function openAttempt(id: string) {
    setBusy(true);
    setError('');
    const { ok, data } = await fetchJson<{
      inProgress: boolean;
      paper?: Paper;
      review?: ReviewPayload;
      error?: string;
    }>(`/api/exams/attempts/${id}`);
    setBusy(false);
    if (!ok) {
      setError(data.error || 'Xatolik');
      return;
    }
    if (data.inProgress && data.paper && !readOnly) openPaper(data.paper);
    else if (data.review) {
      setPaper(null);
      setReview(data.review);
    } else setError('Urinish hali yakunlanmagan');
  }

  const save = useCallback(async () => {
    if (!paper || !dirty.current || submittingRef.current) return;
    dirty.current = false;
    const r = await sendJson<{ savedAt: string }>(`/api/exams/attempts/${paper.attemptId}`, 'PATCH', {
      answers: answersRef.current,
    });
    if (r.ok) setSaveInfo('Saqlandi');
    else {
      setSaveInfo('');
      if (r.error) setError(r.error);
    }
  }, [paper]);

  const submit = useCallback(
    async (auto: boolean) => {
      if (!paper || submittingRef.current) return;
      submittingRef.current = true;
      setBusy(true);
      const r = await sendJson<{ review: ReviewPayload; late: boolean }>(
        `/api/exams/attempts/${paper.attemptId}/submit`,
        'POST',
        { answers: answersRef.current },
      );
      setBusy(false);
      submittingRef.current = false;
      if (!r.ok) {
        setError(r.error);
        return;
      }
      changed.current = true;
      setPaper(null);
      setReview(r.data.review);
      if (auto || r.data.late) setError('Vaqt tugadi: test avtomatik topshirildi.');
      void loadState();
    },
    [paper, loadState],
  );

  // Taymer
  useEffect(() => {
    if (!paper || deadlineRef.current === null) return;
    const t = setInterval(() => {
      const left = Math.max(0, Math.ceil(((deadlineRef.current ?? 0) - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) {
        clearInterval(t);
        void submit(true);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [paper, submit]);

  // Avtosaqlash: har 15 soniyada (o'zgarish bo'lsa)
  useEffect(() => {
    if (!paper) return;
    const t = setInterval(() => void save(), 15_000);
    return () => clearInterval(t);
  }, [paper, save]);

  function setAnswer(qid: string, v: AnswerValue) {
    const next = { ...answersRef.current, [qid]: v };
    answersRef.current = next;
    dirty.current = true;
    setSaveInfo('');
    setAnswers(next);
  }

  const allQuestions = paper?.sections.flatMap((s) => s.questions) ?? [];
  const answeredCount = allQuestions.filter((q) => isAnswered(q, answers[q.id])).length;

  function confirmSubmit() {
    const left = allQuestions.length - answeredCount;
    const msg = left > 0 ? `${left} ta savolga javob berilmagan. Testni topshirasizmi?` : 'Testni topshirasizmi?';
    if (window.confirm(msg)) void submit(false);
  }

  const qNumbers = new Map(allQuestions.map((q, i) => [q.id, i + 1]));

  return (
    <div className="fixed inset-0 z-[60] bg-surface-2 overflow-y-auto">
      <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur border-b border-border">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              if (paper) await save();
              onClose(changed.current);
            }}
            className="p-1.5 rounded-lg text-muted hover:bg-surface-3 cursor-pointer"
            aria-label="Orqaga"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-bold text-fg truncate flex-1">{paper?.title || title}</h2>
          {paper && (
            <>
              <span className="hidden sm:inline text-xs text-muted">
                {answeredCount}/{allQuestions.length} javob {saveInfo && `· ${saveInfo}`}
              </span>
              {remaining !== null && (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-bold tabular-nums ${
                    remaining <= 60 ? 'bg-danger text-white' : 'bg-fg text-surface'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  {fmtClock(remaining)}
                </span>
              )}
            </>
          )}
          {review && (
            <button
              type="button"
              onClick={() => {
                setReview(null);
                setError('');
              }}
              className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
            >
              Urinishlar ro&apos;yxati
            </button>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        {error && <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</div>}

        {loading && (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-muted" />
          </div>
        )}

        {/* Natija */}
        {review && <ExamReview review={review} />}

        {/* Test varag'i */}
        {paper && (
          <>
            {paper.description && (
              <p className="text-sm text-fg-2 whitespace-pre-line bg-surface border border-border rounded-2xl p-4">
                {paper.description}
              </p>
            )}
            {paper.sections.map((s, si) => (
              <div key={s.id ?? `s${si}`} className="space-y-3">
                <SectionHeader s={s} />
                {s.questions.map((q) => {
                  const qNo = qNumbers.get(q.id);
                  return (
                    <div key={q.id} className="p-4 rounded-2xl bg-surface border border-border space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-muted">
                          {qNo}-savol · {KIND_LABELS[q.kind]}
                        </span>
                        <span className="text-[11px] text-muted">{q.points} ball</span>
                      </div>
                      {q.kind !== 'FILL_BLANK' && (
                        <p className="text-sm font-semibold text-fg whitespace-pre-line">{q.text}</p>
                      )}
                      {q.hasImage && <QuestionImage id={q.id} />}
                      <QuestionInput q={q} value={answers[q.id]} onChange={(v) => setAnswer(q.id, v)} />
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="flex justify-end pb-10">
              <button
                type="button"
                disabled={busy}
                onClick={confirmSubmit}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Testni topshirish
              </button>
            </div>
          </>
        )}

        {/* Umumiy ma'lumot va urinishlar */}
        {!paper && !review && state && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-surface border border-border space-y-3">
              {state.exam.description && <p className="text-sm text-fg-2 whitespace-pre-line">{state.exam.description}</p>}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <Info label="Savollar" value={`${state.exam.questionCount} ta (${state.exam.totalPoints} ball)`} />
                <Info label="Vaqt" value={state.exam.timeLimitMin ? `${state.exam.timeLimitMin} daqiqa` : 'Cheklanmagan'} />
                <Info
                  label="Urinishlar"
                  value={
                    state.exam.attemptsAllowed === 0
                      ? `${state.attemptsUsed} / cheksiz`
                      : `${state.attemptsUsed} / ${state.exam.attemptsAllowed}`
                  }
                />
                <Info label="O'tish chegarasi" value={state.exam.passPercent !== null ? `${state.exam.passPercent}%` : '—'} />
                {state.exam.availableFrom && <Info label="Ochiladi" value={fmtDateTime(state.exam.availableFrom)} />}
                {state.exam.availableTo && <Info label="Yopiladi" value={fmtDateTime(state.exam.availableTo)} />}
              </div>
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={!state.canStart || busy}
                    onClick={start}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />}
                    {state.inProgressId ? 'Davom ettirish' : state.attempts.length || state.legacy ? 'Qayta urinish' : 'Testni boshlash'}
                  </button>
                  {state.reason && <span className="text-xs text-muted">{state.reason}</span>}
                  {state.exam.timeLimitMin && !state.inProgressId && state.canStart && (
                    <span className="text-xs text-warning-ink">
                      Boshlaganingizdan keyin vaqt to&apos;xtamaydi ({state.exam.timeLimitMin} daqiqa).
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-surface border border-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border-subtle text-sm font-bold text-fg">Urinishlar</div>
              {state.attempts.length === 0 && !state.legacy ? (
                <p className="p-4 text-sm text-muted">Hali urinish yo&apos;q.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                    <tr>
                      <th scope="col" className="text-left px-4 py-2">#</th>
                      <th scope="col" className="text-left px-4 py-2">Topshirilgan</th>
                      <th scope="col" className="text-left px-4 py-2">Ball</th>
                      <th scope="col" className="text-left px-4 py-2">Natija</th>
                      <th scope="col" />
                    </tr>
                  </thead>
                  <tbody>
                    {state.legacy && (
                      <tr className="border-t border-border-subtle">
                        <td className="px-4 py-2">1</td>
                        <td className="px-4 py-2">{fmtDateTime(state.legacy.submittedAt)}</td>
                        <td className="px-4 py-2">
                          {state.legacy.correct !== null ? `${state.legacy.correct}/${state.legacy.total}` : '—'}
                        </td>
                        <td className="px-4 py-2 text-muted">eski test</td>
                        <td />
                      </tr>
                    )}
                    {state.attempts.map((a) => (
                      <tr key={a.id} className="border-t border-border-subtle">
                        <td className="px-4 py-2">{a.attemptNo}</td>
                        <td className="px-4 py-2">
                          {a.status === 'IN_PROGRESS' ? 'Davom etmoqda' : fmtDateTime(a.submittedAt)}
                          {a.autoFinished && <span className="text-warning-ink"> · vaqt tugagan</span>}
                        </td>
                        <td className="px-4 py-2">
                          {a.score !== null ? `${fmtNum(a.score)}/${fmtNum(a.maxScore)} (${fmtNum(a.percent)}%)` : '—'}
                        </td>
                        <td className="px-4 py-2">
                          {a.passed === null ? '—' : a.passed ? (
                            <span className="text-success-ink font-semibold">O&apos;tdi</span>
                          ) : (
                            <span className="text-danger-ink font-semibold">O&apos;tmadi</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {a.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => openAttempt(a.id)}
                              className="text-primary-ink font-semibold hover:underline cursor-pointer"
                            >
                              Ko&apos;rish
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2.5 rounded-xl bg-surface-2 border border-border-subtle">
      <div className="text-muted">{label}</div>
      <div className="font-semibold text-fg">{value}</div>
    </div>
  );
}
