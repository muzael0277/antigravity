'use client';

import { Fragment, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import ExamReview, { fmtDateTime, fmtNum, type ReviewPayload } from './ExamReview';

interface AttemptBrief {
  id: string;
  attemptNo: number;
  status: string;
  submittedAt: string | null;
  autoFinished: boolean;
  score: number | null;
  maxScore: number | null;
  percent: number | null;
  passed: boolean | null;
}

interface ResultsData {
  exam: { id: string; title: string; passPercent: number | null; attemptsAllowed: number; timeLimitMin: number | null; questionCount: number };
  summary: { students: number; finished: number; averagePercent: number | null; passed: number };
  rows: {
    student: { id: string; fullName: string; phone: string | null };
    attemptsCount: number;
    inProgress: boolean;
    best: { attemptId: string | null; score: number | null; maxScore: number | null; percent: number | null; passed: boolean | null } | null;
    lastSubmittedAt: string | null;
    attempts: AttemptBrief[];
  }[];
}

/** Ustoz / admin: test natijalari jadvali va har bir urinishni ko'rib chiqish */
export default function ExamResults({
  assignmentId,
  title,
  onClose,
}: {
  assignmentId: string;
  title: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<ResultsData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [review, setReview] = useState<{ name: string; payload: ReviewPayload } | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchJson<ResultsData & { error?: string }>(`/api/exams/${assignmentId}/results`).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setData(data);
      else setError(data.error || 'Natijalarni yuklab bo\'lmadi');
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [assignmentId]);

  async function openAttempt(name: string, id: string) {
    setError('');
    const { ok, data } = await fetchJson<{ inProgress: boolean; review?: ReviewPayload; error?: string }>(
      `/api/exams/attempts/${id}`,
    );
    if (!ok) setError(data.error || 'Xatolik');
    else if (data.review) setReview({ name, payload: data.review });
    else setError('Urinish hali yakunlanmagan');
  }

  return (
    <div className="fixed inset-0 z-[60] bg-slate-50 overflow-y-auto">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => (review ? setReview(null) : onClose())}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Orqaga"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-bold text-slate-900 truncate">
            {review ? `${review.name} — urinish` : `Natijalar: ${title}`}
          </h2>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6 space-y-4">
        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
        {loading && (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        )}

        {review && <ExamReview review={review.payload} />}

        {!review && data && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="O'quvchilar" value={String(data.summary.students)} />
              <Stat label="Topshirganlar" value={String(data.summary.finished)} />
              <Stat label="O'rtacha natija" value={data.summary.averagePercent !== null ? `${fmtNum(data.summary.averagePercent)}%` : '—'} />
              <Stat
                label="O'tganlar"
                value={data.exam.passPercent !== null ? `${data.summary.passed} (chegara ${data.exam.passPercent}%)` : '—'}
              />
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2.5">O&apos;quvchi</th>
                    <th className="text-left px-4 py-2.5">Urinishlar</th>
                    <th className="text-left px-4 py-2.5">Eng yaxshi ball</th>
                    <th className="text-left px-4 py-2.5">Foiz</th>
                    <th className="text-left px-4 py-2.5">Holat</th>
                    <th className="text-left px-4 py-2.5">Oxirgi topshirish</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                        Guruhda o&apos;quvchi yo&apos;q
                      </td>
                    </tr>
                  )}
                  {data.rows.map((r) => (
                    <Fragment key={r.student.id}>
                      <tr
                        className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer"
                        onClick={() => setOpenRow((v) => (v === r.student.id ? null : r.student.id))}
                      >
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{r.student.fullName}</td>
                        <td className="px-4 py-2.5">
                          {r.attemptsCount}
                          {r.inProgress && <span className="ml-1 text-xs text-amber-700">(yechmoqda)</span>}
                        </td>
                        <td className="px-4 py-2.5">{r.best ? `${fmtNum(r.best.score)}/${fmtNum(r.best.maxScore)}` : '—'}</td>
                        <td className="px-4 py-2.5">{r.best?.percent !== undefined && r.best?.percent !== null ? `${fmtNum(r.best.percent)}%` : '—'}</td>
                        <td className="px-4 py-2.5">
                          {!r.best ? (
                            <span className="text-slate-400">Topshirmagan</span>
                          ) : r.best.passed === null ? (
                            <span className="text-slate-500">Topshirgan</span>
                          ) : r.best.passed ? (
                            <span className="text-emerald-700 font-semibold">O&apos;tdi</span>
                          ) : (
                            <span className="text-rose-700 font-semibold">O&apos;tmadi</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500">{fmtDateTime(r.lastSubmittedAt)}</td>
                      </tr>
                      {openRow === r.student.id && r.attempts.length > 0 && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={6} className="px-4 py-2">
                            <div className="flex flex-wrap gap-2">
                              {r.attempts.map((a) => (
                                <button
                                  key={a.id}
                                  type="button"
                                  disabled={a.status !== 'SUBMITTED'}
                                  onClick={() => openAttempt(r.student.fullName, a.id)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs hover:border-indigo-300 disabled:opacity-60 cursor-pointer"
                                >
                                  {a.attemptNo}-urinish:{' '}
                                  {a.status === 'SUBMITTED'
                                    ? `${fmtNum(a.score)}/${fmtNum(a.maxScore)} (${fmtNum(a.percent)}%)${a.autoFinished ? ' · vaqt tugagan' : ''}`
                                    : 'davom etmoqda'}
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-400">Urinishlarni ko&apos;rish uchun o&apos;quvchi qatorini bosing.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 rounded-2xl bg-white border border-slate-200">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-bold text-slate-900">{value}</div>
    </div>
  );
}
