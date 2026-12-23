'use client';

import { Fragment, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import ExamReview, { fmtDateTime, fmtNum, type ReviewPayload } from './ExamReview';
import { TableEmpty } from '@/components/ui/Table';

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
    <div className="fixed inset-0 z-[60] bg-surface-2 overflow-y-auto">
      <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur border-b border-border">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => (review ? setReview(null) : onClose())}
            className="p-1.5 rounded-lg text-muted hover:bg-surface-3 cursor-pointer"
            aria-label="Orqaga"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-bold text-fg truncate">
            {review ? `${review.name} — urinish` : `Natijalar: ${title}`}
          </h2>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6 space-y-4">
        {error && <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</div>}
        {loading && (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-muted" />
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

            <div className="rounded-2xl bg-surface border border-border relative overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                  <tr>
                    <th scope="col" className="text-left px-4 py-2.5">O&apos;quvchi</th>
                    <th scope="col" className="text-left px-4 py-2.5">Urinishlar</th>
                    <th scope="col" className="text-left px-4 py-2.5">Eng yaxshi ball</th>
                    <th scope="col" className="text-left px-4 py-2.5">Foiz</th>
                    <th scope="col" className="text-left px-4 py-2.5">Holat</th>
                    <th scope="col" className="text-left px-4 py-2.5">Oxirgi topshirish</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <TableEmpty colSpan={6} title={<>Guruhda o&apos;quvchi yo&apos;q</>} />
                  )}
                  {data.rows.map((r) => (
                    <Fragment key={r.student.id}>
                      <tr
                        className="border-t border-border-subtle hover:bg-surface-2 cursor-pointer"
                        onClick={() => setOpenRow((v) => (v === r.student.id ? null : r.student.id))}
                      >
                        <td className="px-4 py-2.5 font-semibold text-fg">{r.student.fullName}</td>
                        <td className="px-4 py-2.5">
                          {r.attemptsCount}
                          {r.inProgress && <span className="ml-1 text-xs text-warning-ink">(yechmoqda)</span>}
                        </td>
                        <td className="px-4 py-2.5">{r.best ? `${fmtNum(r.best.score)}/${fmtNum(r.best.maxScore)}` : '—'}</td>
                        <td className="px-4 py-2.5">{r.best?.percent !== undefined && r.best?.percent !== null ? `${fmtNum(r.best.percent)}%` : '—'}</td>
                        <td className="px-4 py-2.5">
                          {!r.best ? (
                            <span className="text-muted">Topshirmagan</span>
                          ) : r.best.passed === null ? (
                            <span className="text-muted">Topshirgan</span>
                          ) : r.best.passed ? (
                            <span className="text-success-ink font-semibold">O&apos;tdi</span>
                          ) : (
                            <span className="text-danger-ink font-semibold">O&apos;tmadi</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-muted">{fmtDateTime(r.lastSubmittedAt)}</td>
                      </tr>
                      {openRow === r.student.id && r.attempts.length > 0 && (
                        <tr className="bg-surface-2/60">
                          <td colSpan={6} className="px-4 py-2">
                            <div className="flex flex-wrap gap-2">
                              {r.attempts.map((a) => (
                                <button
                                  key={a.id}
                                  type="button"
                                  disabled={a.status !== 'SUBMITTED'}
                                  onClick={() => openAttempt(r.student.fullName, a.id)}
                                  className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs hover:border-primary-line disabled:opacity-60 cursor-pointer"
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
            <p className="text-xs text-muted">Urinishlarni ko&apos;rish uchun o&apos;quvchi qatorini bosing.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 rounded-2xl bg-surface border border-border">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-lg font-bold text-fg">{value}</div>
    </div>
  );
}
