'use client';

/**
 * O'quvchi profilining o'quv bo'limlari: davomat, baholar, uy vazifalari va onlayn testlar. Ma'lumot
 * `/api/students/[id]/tabs/[tab]` dan olinadi, hisob-kitoblar serverda (student-tabs.ts), bu yerda faqat ko'rsatiladi.
 */
import StatCard, { StatGrid } from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { useTabData } from './useTabData';
import { Card, ErrorBox, LoadingBlock, fmtDate, fmtIsoDate } from './parts';

/** Bo'lim ma'lumotini yuklaydi va yuklanish/xato holatlarini ko'rsatadi */
export function TabFrame<T>({
  studentId,
  tab,
  children,
}: {
  studentId: string;
  tab: string;
  children: (data: T) => React.ReactNode;
}) {
  const { loading, data, error } = useTabData<T>(studentId, tab);
  if (loading) return <LoadingBlock />;
  if (error || !data) return <ErrorBox>{error || "Ma'lumotni yuklab bo'lmadi"}</ErrorBox>;
  return <div className="space-y-4">{children(data)}</div>;
}

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

const ATTENDANCE: Record<string, { label: string; tone: Tone }> = {
  PRESENT: { label: 'Keldi', tone: 'success' },
  ABSENT: { label: 'Kelmadi', tone: 'danger' },
  LATE: { label: 'Kechikdi', tone: 'warning' },
};

const HW_GRADE: Record<string, { label: string; tone: Tone }> = {
  EXCELLENT: { label: "A'lo", tone: 'success' },
  GOOD: { label: 'Yaxshi', tone: 'info' },
  UNSATISFACTORY: { label: 'Qoniqarsiz', tone: 'danger' },
};

const Truncated = () => (
  <p className="text-xs text-muted">Juda ko&apos;p yozuv bor: hisob-kitob eng so&apos;nggi 3000 ta dars bo&apos;yicha.</p>
);

// ---------------------------------------------------------------------------
// Davomat
// ---------------------------------------------------------------------------

interface AttendanceData {
  summary: {
    total: number;
    present: number;
    absent: number;
    late: number;
    rate: number | null;
    byGroup: { groupId: string; groupName: string; total: number; present: number; absent: number; late: number; rate: number | null }[];
  };
  items: { id: string; lessonDate: string; groupName: string; topic: string | null; status: string; comment: string | null }[];
  truncated: boolean;
}

export function AttendanceTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<AttendanceData> studentId={studentId} tab="attendance">
      {(d) =>
        d.summary.total === 0 ? (
          <EmptyState title="Davomat yozuvlari yo'q" description="O'quvchi uchun hali dars davomati belgilanmagan." />
        ) : (
          <>
            <StatGrid>
              <StatCard label="Qatnashish" value={pct(d.summary.rate)} tone="primary" />
              <StatCard label="Keldi" value={d.summary.present} tone="success" colorValue />
              <StatCard label="Kechikdi" value={d.summary.late} tone="warning" colorValue />
              <StatCard label="Kelmadi" value={d.summary.absent} tone="danger" colorValue />
            </StatGrid>
            {d.truncated && <Truncated />}
            {d.summary.byGroup.length > 1 && (
              <Table minWidth={520} caption="Guruhlar bo'yicha davomat">
                <THead>
                  <tr>
                    <TH>Guruh</TH>
                    <TH className="text-right">Darslar</TH>
                    <TH className="text-right">Keldi</TH>
                    <TH className="text-right">Kechikdi</TH>
                    <TH className="text-right">Kelmadi</TH>
                    <TH className="text-right">Qatnashish</TH>
                  </tr>
                </THead>
                <tbody className={tbodyClass}>
                  {d.summary.byGroup.map((g) => (
                    <tr key={g.groupId} className={trClass}>
                      <TD className="font-medium text-fg">{g.groupName}</TD>
                      <TD className="text-right tabular-nums">{g.total}</TD>
                      <TD className="text-right tabular-nums">{g.present}</TD>
                      <TD className="text-right tabular-nums">{g.late}</TD>
                      <TD className="text-right tabular-nums">{g.absent}</TD>
                      <TD className="text-right tabular-nums font-semibold">{pct(g.rate)}</TD>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <Table minWidth={560} caption="So'nggi darslar">
              <THead>
                <tr>
                  <TH>Sana</TH>
                  <TH>Guruh</TH>
                  <TH>Mavzu</TH>
                  <TH>Holat</TH>
                  <TH>Izoh</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.items.map((r) => {
                  const st = ATTENDANCE[r.status] ?? { label: r.status, tone: 'neutral' as Tone };
                  return (
                    <tr key={r.id} className={trClass}>
                      <TD className="whitespace-nowrap">{fmtDate(r.lessonDate)}</TD>
                      <TD>{r.groupName}</TD>
                      <TD className="text-muted">{r.topic || '—'}</TD>
                      <TD>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </TD>
                      <TD className="text-muted text-xs">{r.comment || '—'}</TD>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </>
        )
      }
    </TabFrame>
  );
}

// ---------------------------------------------------------------------------
// Baholar
// ---------------------------------------------------------------------------

interface GradesData {
  summary: { count: number; average: number | null; byGroup: { groupId: string; groupName: string; count: number; average: number }[] };
  items: { id: string; lessonDate: string; groupName: string; topic: string | null; score: number | null }[];
  truncated: boolean;
}

export function GradesTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<GradesData> studentId={studentId} tab="grades">
      {(d) =>
        d.summary.count === 0 ? (
          <EmptyState title="Baholar yo'q" description="O'quvchiga hali dars bahosi qo'yilmagan." />
        ) : (
          <>
            <StatGrid>
              <StatCard label="O'rtacha baho" value={d.summary.average ?? '—'} tone="primary" />
              <StatCard label="Baholar soni" value={d.summary.count} />
            </StatGrid>
            {d.truncated && <Truncated />}
            {d.summary.byGroup.length > 1 && (
              <Card title="Guruhlar bo'yicha o'rtacha">
                <ul className="divide-y divide-border-subtle">
                  {d.summary.byGroup.map((g) => (
                    <li key={g.groupId} className="flex items-center justify-between px-5 py-2.5 text-sm">
                      <span className="text-fg">{g.groupName}</span>
                      <span className="text-muted">
                        <b className="text-fg tabular-nums">{g.average}</b> ({g.count} ta)
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <Table minWidth={460} caption="So'nggi baholar">
              <THead>
                <tr>
                  <TH>Sana</TH>
                  <TH>Guruh</TH>
                  <TH>Mavzu</TH>
                  <TH className="text-right">Baho</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.items.map((r) => (
                  <tr key={r.id} className={trClass}>
                    <TD className="whitespace-nowrap">{fmtDate(r.lessonDate)}</TD>
                    <TD>{r.groupName}</TD>
                    <TD className="text-muted">{r.topic || '—'}</TD>
                    <TD className="text-right font-semibold tabular-nums">{r.score}</TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )
      }
    </TabFrame>
  );
}

// ---------------------------------------------------------------------------
// Uy vazifalari
// ---------------------------------------------------------------------------

interface HomeworkData {
  summary: { submitted: number; graded: number; averageScore: number | null; pending: number; overdue: number };
  lessonGrades: {
    counts: { total: number; EXCELLENT: number; GOOD: number; UNSATISFACTORY: number };
    items: { id: string; lessonDate: string; groupName: string; topic: string | null; homeworkGrade: string | null }[];
  };
  submissions: {
    id: string;
    title: string;
    groupName: string;
    dueDate: string | null;
    submittedAt: string;
    gradedAt: string | null;
    score: number | null;
    homeworkGrade: string | null;
    teacherComment: string | null;
  }[];
  pending: { id: string; title: string; groupName: string; dueDate: string | null; overdue: boolean }[];
  truncated: boolean;
}

export function HomeworkTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<HomeworkData> studentId={studentId} tab="homework">
      {(d) => {
        const empty = d.summary.submitted === 0 && d.summary.pending === 0 && d.lessonGrades.counts.total === 0;
        if (empty) return <EmptyState title="Uy vazifalari yo'q" description="Hali vazifa topshirilmagan va baholanmagan." />;
        return (
          <>
            <StatGrid>
              <StatCard label="Topshirilgan" value={d.summary.submitted} />
              <StatCard label="Baholangan" value={d.summary.graded} tone="success" colorValue />
              <StatCard label="O'rtacha ball" value={d.summary.averageScore ?? '—'} tone="primary" />
              <StatCard
                label="Topshirilmagan"
                value={d.summary.pending}
                tone={d.summary.overdue > 0 ? 'danger' : 'warning'}
                colorValue
                hint={d.summary.overdue > 0 ? `${d.summary.overdue} tasi muddati o'tgan` : undefined}
              />
            </StatGrid>
            {d.truncated && <Truncated />}

            {d.pending.length > 0 && (
              <Card title="Topshirilmagan vazifalar">
                <ul className="divide-y divide-border-subtle">
                  {d.pending.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                      <span>
                        <span className="font-medium text-fg">{p.title}</span>
                        <span className="text-muted"> · {p.groupName}</span>
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted">
                        {p.dueDate && <>muddat: {fmtDate(p.dueDate)}</>}
                        {p.overdue && <Badge tone="danger">Muddati o&apos;tgan</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {d.submissions.length > 0 && (
              <Table minWidth={640} caption="Topshirilgan vazifalar">
                <THead>
                  <tr>
                    <TH>Vazifa</TH>
                    <TH>Guruh</TH>
                    <TH>Topshirgan</TH>
                    <TH>Baho</TH>
                    <TH>Izoh</TH>
                  </tr>
                </THead>
                <tbody className={tbodyClass}>
                  {d.submissions.map((s) => (
                    <tr key={s.id} className={trClass}>
                      <TD className="font-medium text-fg">{s.title}</TD>
                      <TD>{s.groupName}</TD>
                      <TD className="whitespace-nowrap text-muted">{fmtIsoDate(s.submittedAt)}</TD>
                      <TD className="whitespace-nowrap">
                        {s.score !== null ? (
                          <b className="tabular-nums">{s.score}</b>
                        ) : s.homeworkGrade ? (
                          <Badge tone={HW_GRADE[s.homeworkGrade]?.tone}>{HW_GRADE[s.homeworkGrade]?.label ?? s.homeworkGrade}</Badge>
                        ) : (
                          <span className="text-muted">Tekshirilmagan</span>
                        )}
                      </TD>
                      <TD className="text-xs text-muted">{s.teacherComment || '—'}</TD>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            {d.lessonGrades.counts.total > 0 && (
              <Card title="Darsdagi uy vazifasi baholari">
                <div className="flex flex-wrap gap-2 px-5 py-3">
                  {(['EXCELLENT', 'GOOD', 'UNSATISFACTORY'] as const).map((g) => (
                    <Badge key={g} tone={HW_GRADE[g].tone}>
                      {HW_GRADE[g].label}: {d.lessonGrades.counts[g]}
                    </Badge>
                  ))}
                </div>
                <ul className="divide-y divide-border-subtle border-t border-border-subtle">
                  {d.lessonGrades.items.slice(0, 20).map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2 px-5 py-2 text-sm">
                      <span className="text-fg-2">
                        {fmtDate(i.lessonDate)} · {i.groupName}
                        {i.topic ? ` · ${i.topic}` : ''}
                      </span>
                      {i.homeworkGrade && <Badge tone={HW_GRADE[i.homeworkGrade]?.tone}>{HW_GRADE[i.homeworkGrade]?.label ?? i.homeworkGrade}</Badge>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        );
      }}
    </TabFrame>
  );
}

// ---------------------------------------------------------------------------
// Onlayn testlar
// ---------------------------------------------------------------------------

interface OnlineTestsData {
  summary: { attempts: number; finished: number; averagePercent: number | null; passed: number };
  items: {
    id: string;
    source: 'ATTEMPT' | 'LEGACY';
    title: string;
    groupName: string;
    attemptNo: number;
    status: string;
    date: string;
    percent: number | null;
    correct: number | null;
    total: number | null;
    passed: boolean | null;
    autoFinished: boolean;
  }[];
}

const ATTEMPT_STATUS: Record<string, string> = { SUBMITTED: 'Topshirildi', IN_PROGRESS: 'Jarayonda' };

export function OnlineTestsTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<OnlineTestsData> studentId={studentId} tab="online-tests">
      {(d) =>
        d.summary.attempts === 0 ? (
          <EmptyState title="Onlayn testlar yo'q" description="O'quvchi hali onlayn test topshirmagan." />
        ) : (
          <>
            <StatGrid>
              <StatCard label="Urinishlar" value={d.summary.attempts} />
              <StatCard label="Yakunlangan" value={d.summary.finished} />
              <StatCard label="O'rtacha natija" value={pct(d.summary.averagePercent)} tone="primary" />
              <StatCard label="O'tgan" value={d.summary.passed} tone="success" colorValue />
            </StatGrid>
            <Table minWidth={640} caption="Onlayn test natijalari">
              <THead>
                <tr>
                  <TH>Test</TH>
                  <TH>Guruh</TH>
                  <TH>Urinish</TH>
                  <TH>Sana</TH>
                  <TH className="text-right">Natija</TH>
                  <TH>Holat</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.items.map((i) => (
                  <tr key={`${i.source}-${i.id}`} className={trClass}>
                    <TD className="font-medium text-fg">{i.title}</TD>
                    <TD>{i.groupName}</TD>
                    <TD className="tabular-nums">{i.attemptNo}</TD>
                    <TD className="whitespace-nowrap text-muted">{fmtIsoDate(i.date)}</TD>
                    <TD className="text-right whitespace-nowrap tabular-nums">
                      {i.percent === null ? (
                        '—'
                      ) : (
                        <>
                          <b>{i.percent}%</b>
                          {i.correct !== null && i.total !== null && (
                            <span className="text-xs text-muted">
                              {' '}
                              ({i.correct}/{i.total})
                            </span>
                          )}
                        </>
                      )}
                    </TD>
                    <TD>
                      {i.passed === true ? (
                        <Badge tone="success">O&apos;tdi</Badge>
                      ) : i.passed === false ? (
                        <Badge tone="danger">O&apos;tmadi</Badge>
                      ) : (
                        <span className="text-xs text-muted">{ATTEMPT_STATUS[i.status] ?? i.status}</span>
                      )}
                      {i.autoFinished && <span className="ml-1 text-[11px] text-muted">(vaqt tugadi)</span>}
                    </TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )
      }
    </TabFrame>
  );
}
