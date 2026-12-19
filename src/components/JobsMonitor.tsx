'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Activity } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { PageTitle } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';

interface JobRow {
  id: string;
  name: string;
  label: string;
  trigger: 'CRON' | 'MANUAL' | 'RETRY';
  status: 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  processed: number;
  failed: number;
  detail: Record<string, number | string | boolean> | null;
  errorDetails: { ref: string; message: string }[] | null;
  retryOfId: string | null;
  canRetry: boolean;
}

const STATUS: Record<JobRow['status'], { label: string; tone: 'info' | 'success' | 'warning' | 'danger' }> = {
  RUNNING: { label: 'Ishlayapti', tone: 'info' },
  SUCCESS: { label: 'Muvaffaqiyatli', tone: 'success' },
  PARTIAL: { label: 'Qisman xato', tone: 'warning' },
  FAILED: { label: 'Xato', tone: 'danger' },
};

const TRIGGER: Record<JobRow['trigger'], string> = {
  CRON: 'Avtomatik (kunlik)',
  MANUAL: "Qo'lda",
  RETRY: 'Qayta urinish',
};

const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ru-RU', {
        timeZone: 'Asia/Tashkent',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

function duration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

/** Fon ishlari: ish nomi, boshlanish/tugash, davomiylik, holat, qayta ishlangan/xato yozuvlar, xato tafsiloti, qayta urinish */
export default function JobsMonitor({ canRetry }: { canRetry: boolean }) {
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ jobs?: JobRow[]; error?: string }>('/api/jobs?take=100').then(({ ok, data }) => {
      if (ignore) return;
      if (!ok) {
        setError(data.error || "Fon ishlarini yuklab bo'lmadi");
        return;
      }
      setError('');
      setJobs(data.jobs ?? []);
    });
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  async function retry(job: JobRow) {
    setBusyId(job.id);
    setNotice(null);
    const { ok, data, error: err } = await sendJson<{ status?: string; processed?: number; failed?: number }>(
      `/api/jobs/${job.id}/retry`,
      'POST'
    );
    setBusyId(null);
    if (!ok) {
      setNotice({ kind: 'error', text: err });
      return;
    }
    setNotice({
      kind: data.failed ? 'error' : 'ok',
      text: data.failed
        ? `Qayta urinish tugadi, lekin ${data.failed} ta yozuvda xato qoldi.`
        : 'Qayta urinish muvaffaqiyatli bajarildi.',
    });
    reload();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PageTitle
          title="Fon ishlari"
          description="Avtomatik va qo'lda ishga tushirilgan hisoblash, xabar va post ishlari: holati, davomiyligi va xatolari."
          icon={<Activity className="w-5 h-5" />}
        />
        <Button variant="secondary" icon={<RefreshCw className="w-4 h-4" />} onClick={reload}>
          Yangilash
        </Button>
      </div>

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`text-sm font-medium ${notice.kind === 'error' ? 'text-danger-ink' : 'text-success-ink'}`}
        >
          {notice.text}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      )}

      {jobs === null && !error ? (
        <div className="h-40 rounded-2xl skeleton-shimmer" />
      ) : jobs && jobs.length === 0 ? (
        <EmptyState
          className="bg-surface border border-border rounded-2xl shadow-card"
          title="Hozircha fon ishlari bajarilmagan"
          description="Kunlik avtomatik ish yoki 'Muddati kelganlarni hisoblash' tugmasi ishga tushganda shu yerda ko'rinadi."
        />
      ) : (
        jobs && (
          <Table minWidth={980} caption="Fon ishlari">
            <THead>
              <tr>
                <TH>Ish</TH>
                <TH>Boshlandi</TH>
                <TH>Tugadi</TH>
                <TH>Davomiyligi</TH>
                <TH>Holat</TH>
                <TH className="text-right">Qayta ishlangan</TH>
                <TH className="text-right">Xato</TH>
                <TH className="text-right">Amal</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {jobs.map((j) => {
                const st = STATUS[j.status];
                const errs = j.errorDetails ?? [];
                return (
                  <tr key={j.id} className={trClass}>
                    <TD>
                      <p className="font-medium text-fg">{j.label}</p>
                      <p className="text-xs text-muted">
                        {TRIGGER[j.trigger]}
                        {j.retryOfId ? ' (oldingi ishni takrorlash)' : ''}
                      </p>
                      {j.detail && Object.keys(j.detail).length > 0 && (
                        <p className="text-xs text-muted">
                          {Object.entries(j.detail)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' • ')}
                        </p>
                      )}
                      {errs.length > 0 && (
                        <div className="mt-1">
                          <button
                            type="button"
                            onClick={() => setOpenId(openId === j.id ? null : j.id)}
                            aria-expanded={openId === j.id}
                            className="text-xs font-semibold text-danger-ink hover:underline cursor-pointer"
                          >
                            {openId === j.id ? 'Xato tafsilotini yashirish' : `Xato tafsiloti (${errs.length})`}
                          </button>
                          {openId === j.id && (
                            <ul className="mt-1 space-y-0.5 text-xs text-fg-2 max-w-md">
                              {errs.map((e, i) => (
                                <li key={`${e.ref}-${i}`}>
                                  <span className="font-mono text-muted">{e.ref}</span>: {e.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </TD>
                    <TD className="whitespace-nowrap text-xs">{dateTime(j.startedAt)}</TD>
                    <TD className="whitespace-nowrap text-xs">{dateTime(j.finishedAt)}</TD>
                    <TD className="whitespace-nowrap">{duration(j.durationMs)}</TD>
                    <TD>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </TD>
                    <TD className="text-right">{j.processed}</TD>
                    <TD className={`text-right ${j.failed > 0 ? 'font-semibold text-danger-ink' : ''}`}>{j.failed}</TD>
                    <TD className="text-right">
                      {j.canRetry && canRetry ? (
                        <Button
                          size="sm"
                          variant="soft"
                          icon={<RotateCcw className="w-3.5 h-3.5" />}
                          loading={busyId === j.id}
                          onClick={() => retry(j)}
                        >
                          Qayta urinish
                        </Button>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </TD>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )
      )}
      <p className="text-xs text-muted">
        Qayta urinish xavfsiz: allaqachon yozilgan hisoblar takrorlanmaydi, faqat yetishmaganlari yoziladi.
      </p>
    </div>
  );
}
