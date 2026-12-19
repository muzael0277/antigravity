'use client';

/**
 * Guruh profili: sarlavha (holat, jadval, bandlik), yaqin darslar va 10 ta bo'lim (o'quvchilar, davomat, baholar,
 * uy vazifalari, imtihonlar, onlayn testlar, ballar, chegirmalar, moliyaviy xulosa, tarix).
 * Bo'limlar ro'yxatini va har bir bo'lim ma'lumotini server huquqqa qarab beradi (`/api/groups/[id]/profile`).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays } from 'lucide-react';
import Tabs, { tabId, tabPanelId } from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import StatCard, { StatGrid } from '@/components/ui/StatCard';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { Card, ErrorBox, LoadingBlock, fmtDate, fmtIsoDate, fmtMoney } from '@/components/student/parts';
import { fetchJson } from '@/lib/fetch-json';
import { GROUP_STATUS_LABELS, EXCEPTION_LABELS, WEEKDAY_NAMES, type Occurrence } from '@/lib/group-schedule';
import { STUDENT_STATUS_LABELS, type StudentStatusValue } from '@/lib/student-profile';

const PREFIX = 'group-profile';

type TabId =
  | 'students'
  | 'attendance'
  | 'grades'
  | 'homework'
  | 'exams'
  | 'online-tests'
  | 'points'
  | 'discounts'
  | 'finance'
  | 'history';

interface Overview {
  group: {
    id: string;
    name: string;
    isActive: boolean;
    academicStatus: 'PLANNED' | 'ACTIVE' | 'GRADUATED';
    graduatedOn: string | null;
    startDate: string | null;
    endDate: string | null;
    capacity: number | null;
    scheduleText: string;
    course: { id: string; name: string } | null;
    teacher: { id: string; fullName: string } | null;
    assistantTeacher: { id: string; fullName: string } | null;
    room: { id: string; name: string } | null;
    branch: { id: string; name: string } | null;
  };
  occupancy: { count: number; capacity: number | null; percent: number | null; free: number | null; full: boolean };
  waitlistCount: number;
  upcoming: Occurrence[];
  tabs: { id: TabId; label: string }[];
}

type Load<T> = { key: string; data: T | null; error: string } | null;

/** So'rov kaliti bilan holat saqlanadi: bo'lim almashganda "yuklanmoqda" o'zi hosil bo'ladi */
function useGroupData<T>(groupId: string, tab: string | null): { loading: boolean; data: T | null; error: string } {
  const [state, setState] = useState<Load<T>>(null);
  const key = `${groupId}:${tab ?? ''}`;
  useEffect(() => {
    let ignore = false;
    const url = `/api/groups/${encodeURIComponent(groupId)}/profile${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
    fetchJson<T & { error?: string }>(url).then(({ ok, data }) => {
      if (ignore) return;
      setState({
        key,
        data: ok ? (data as T) : null,
        error: ok ? '' : ((data as { error?: string }).error ?? "Ma'lumotni yuklab bo'lmadi"),
      });
    });
    return () => {
      ignore = true;
    };
  }, [key, groupId, tab]);
  const ready = state !== null && state.key === key;
  return { loading: !ready, data: ready ? state.data : null, error: ready ? state.error : '' };
}

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

const STATUS_TONE: Record<Overview['group']['academicStatus'], Tone> = {
  PLANNED: 'info',
  ACTIVE: 'success',
  GRADUATED: 'primary',
};

function TabFrame<T>({ groupId, tab, children }: { groupId: string; tab: TabId; children: (data: T) => React.ReactNode }) {
  const { loading, data, error } = useGroupData<T>(groupId, tab);
  if (loading) return <LoadingBlock />;
  if (error || !data) return <ErrorBox>{error || "Ma'lumotni yuklab bo'lmadi"}</ErrorBox>;
  return <div className="space-y-4">{children(data)}</div>;
}

interface PlaceholderData {
  placeholder?: { title: string; text: string };
}

function PlaceholderTab({ groupId, tab }: { groupId: string; tab: TabId }) {
  return (
    <TabFrame<PlaceholderData> groupId={groupId} tab={tab}>
      {(d) => <EmptyState title={d.placeholder?.title ?? 'Bo\'lim'} description={d.placeholder?.text ?? ''} />}
    </TabFrame>
  );
}

// ---------------------------------------------------------------------------
// Bo'limlar
// ---------------------------------------------------------------------------

interface StudentsData {
  members: {
    id: string;
    fullName: string;
    phone: string | null;
    studentCode: string | null;
    studentStatus: StudentStatusValue;
    isActive: boolean;
    joinedAt: string;
    lessons: number;
    attendanceRate: number | null;
    balance: number | null;
  }[];
}

function StudentsTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<StudentsData> groupId={groupId} tab="students">
      {(d) =>
        d.members.length === 0 ? (
          <EmptyState title="Guruhda o'quvchilar yo'q" description="O'quvchini «Guruhlar» sahifasidan qo'shing." />
        ) : (
          <Table minWidth={640} caption="Guruh o'quvchilari">
            <THead>
              <tr>
                <TH>O&apos;quvchi</TH>
                <TH>Kod</TH>
                <TH>Holat</TH>
                <TH>Qo&apos;shilgan</TH>
                <TH className="text-right">Qatnashish</TH>
                <TH className="text-right">Balans</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {d.members.map((m) => (
                <tr key={m.id} className={trClass}>
                  <TD className="font-medium text-fg">
                    <Link href={`/dashboard/students/${m.id}`} className="hover:underline">
                      {m.fullName}
                    </Link>
                    {m.phone && <div className="text-xs text-muted font-normal">{m.phone}</div>}
                  </TD>
                  <TD className="text-muted">{m.studentCode ?? '—'}</TD>
                  <TD>
                    <Badge tone={m.studentStatus === 'ACTIVE' ? 'success' : 'neutral'}>
                      {STUDENT_STATUS_LABELS[m.studentStatus] ?? m.studentStatus}
                    </Badge>
                  </TD>
                  <TD className="whitespace-nowrap">{fmtIsoDate(m.joinedAt)}</TD>
                  <TD className="text-right tabular-nums">
                    {pct(m.attendanceRate)} <span className="text-xs text-muted">({m.lessons})</span>
                  </TD>
                  <TD className={`text-right tabular-nums ${m.balance !== null && m.balance < 0 ? 'text-danger-ink font-semibold' : ''}`}>
                    {m.balance === null ? '—' : fmtMoney(m.balance)}
                  </TD>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    </TabFrame>
  );
}

interface AttendanceData {
  summary: { lessons: number; rate: number | null };
  items: { id: string; lessonDate: string; topic: string | null; present: number; late: number; absent: number; rate: number | null }[];
}

function AttendanceTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<AttendanceData> groupId={groupId} tab="attendance">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Davomat yozuvlari yo'q" description="Guruhda hali dars davomati belgilanmagan." />
        ) : (
          <>
            <StatGrid>
              <StatCard label="O'tgan darslar" value={d.summary.lessons} tone="primary" />
              <StatCard label="O'rtacha qatnashish" value={pct(d.summary.rate)} tone="success" colorValue />
            </StatGrid>
            <Table minWidth={560} caption="So'nggi darslar davomati">
              <THead>
                <tr>
                  <TH>Sana</TH>
                  <TH>Mavzu</TH>
                  <TH className="text-right">Keldi</TH>
                  <TH className="text-right">Kechikdi</TH>
                  <TH className="text-right">Kelmadi</TH>
                  <TH className="text-right">Qatnashish</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.items.map((r) => (
                  <tr key={r.id} className={trClass}>
                    <TD className="whitespace-nowrap">{fmtDate(r.lessonDate)}</TD>
                    <TD className="text-muted">{r.topic || '—'}</TD>
                    <TD className="text-right tabular-nums">{r.present}</TD>
                    <TD className="text-right tabular-nums">{r.late}</TD>
                    <TD className="text-right tabular-nums">{r.absent}</TD>
                    <TD className="text-right tabular-nums font-semibold">{pct(r.rate)}</TD>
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

interface GradesData {
  average: number | null;
  students: { id: string; fullName: string; average: number | null; graded: number; excellent: number; good: number; unsatisfactory: number }[];
}

function GradesTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<GradesData> groupId={groupId} tab="grades">
      {(d) =>
        d.students.length === 0 ? (
          <EmptyState title="Baholar yo'q" description="Guruhda hali baho yoki uy vazifasi bahosi qo'yilmagan." />
        ) : (
          <>
            <StatGrid>
              <StatCard label="Guruh o'rtacha bahosi" value={d.average ?? '—'} tone="primary" />
            </StatGrid>
            <Table minWidth={560} caption="O'quvchilar baholari">
              <THead>
                <tr>
                  <TH>O&apos;quvchi</TH>
                  <TH className="text-right">O&apos;rtacha</TH>
                  <TH className="text-right">Baholar soni</TH>
                  <TH className="text-right">A&apos;lo</TH>
                  <TH className="text-right">Yaxshi</TH>
                  <TH className="text-right">Qoniqarsiz</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.students.map((s) => (
                  <tr key={s.id} className={trClass}>
                    <TD className="font-medium text-fg">{s.fullName}</TD>
                    <TD className="text-right tabular-nums font-semibold">{s.average ?? '—'}</TD>
                    <TD className="text-right tabular-nums">{s.graded}</TD>
                    <TD className="text-right tabular-nums">{s.excellent}</TD>
                    <TD className="text-right tabular-nums">{s.good}</TD>
                    <TD className="text-right tabular-nums">{s.unsatisfactory}</TD>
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

interface HomeworkData {
  members: number;
  items: { id: string; title: string; dueDate: string | null; createdAt: string; submitted: number; averageScore: number | null }[];
}

function HomeworkTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<HomeworkData> groupId={groupId} tab="homework">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Uy vazifalari yo'q" description="Bu guruhga hali uy vazifasi berilmagan." />
        ) : (
          <Table minWidth={560} caption="Uy vazifalari">
            <THead>
              <tr>
                <TH>Vazifa</TH>
                <TH>Muddat</TH>
                <TH className="text-right">Topshirgan</TH>
                <TH className="text-right">O&apos;rtacha ball</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {d.items.map((a) => (
                <tr key={a.id} className={trClass}>
                  <TD className="font-medium text-fg">{a.title}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(a.dueDate)}</TD>
                  <TD className="text-right tabular-nums">
                    {a.submitted} / {d.members}
                  </TD>
                  <TD className="text-right tabular-nums">{a.averageScore ?? '—'}</TD>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    </TabFrame>
  );
}

interface OnlineTestsData {
  items: { id: string; title: string; passPercent: number | null; createdAt: string; attempts: number; students: number; averagePercent: number | null; passed: number }[];
}

function OnlineTestsTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<OnlineTestsData> groupId={groupId} tab="online-tests">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Onlayn testlar yo'q" description="Bu guruhga hali onlayn test berilmagan." />
        ) : (
          <Table minWidth={600} caption="Onlayn testlar">
            <THead>
              <tr>
                <TH>Test</TH>
                <TH className="text-right">O&apos;tish bali</TH>
                <TH className="text-right">Urinishlar</TH>
                <TH className="text-right">O&apos;quvchilar</TH>
                <TH className="text-right">O&apos;rtacha</TH>
                <TH className="text-right">O&apos;tgan</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {d.items.map((t) => (
                <tr key={t.id} className={trClass}>
                  <TD className="font-medium text-fg">{t.title}</TD>
                  <TD className="text-right tabular-nums">{t.passPercent === null ? '—' : `${t.passPercent}%`}</TD>
                  <TD className="text-right tabular-nums">{t.attempts}</TD>
                  <TD className="text-right tabular-nums">{t.students}</TD>
                  <TD className="text-right tabular-nums">{pct(t.averagePercent)}</TD>
                  <TD className="text-right tabular-nums">{t.passed}</TD>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    </TabFrame>
  );
}

interface DiscountsData {
  items: {
    id: string;
    price: number | null;
    discountPercent: number | null;
    discountAmount: number | null;
    validFrom: string | null;
    validTo: string | null;
    note: string | null;
    student: { id: string; fullName: string };
  }[];
}

function DiscountsTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<DiscountsData> groupId={groupId} tab="discounts">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Individual narx va chegirmalar yo'q" description="Bu guruhda hech kimga alohida narx yoki chegirma belgilanmagan." />
        ) : (
          <Table minWidth={620} caption="Chegirmalar va individual narxlar">
            <THead>
              <tr>
                <TH>O&apos;quvchi</TH>
                <TH className="text-right">Shaxsiy narx</TH>
                <TH className="text-right">Chegirma</TH>
                <TH>Amal qilish muddati</TH>
                <TH>Izoh</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {d.items.map((r) => (
                <tr key={r.id} className={trClass}>
                  <TD className="font-medium text-fg">
                    <Link href={`/dashboard/students/${r.student.id}`} className="hover:underline">
                      {r.student.fullName}
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{r.price === null ? '—' : `${fmtMoney(r.price)} so'm`}</TD>
                  <TD className="text-right tabular-nums">
                    {r.discountPercent !== null
                      ? `${r.discountPercent}%`
                      : r.discountAmount !== null
                        ? `${fmtMoney(r.discountAmount)} so'm`
                        : '—'}
                  </TD>
                  <TD className="whitespace-nowrap text-muted">
                    {r.validFrom || r.validTo ? `${fmtDate(r.validFrom)} — ${fmtDate(r.validTo)}` : 'Muddatsiz'}
                  </TD>
                  <TD className="text-muted text-xs">{r.note || '—'}</TD>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    </TabFrame>
  );
}

interface FinanceData {
  charged: number;
  chargeRefunds: number;
  netCharged: number;
  chargesCount: number;
  paymentsTagged: number;
  paymentsCount: number;
  students: number;
  debtors: number;
  debt: number;
}

function FinanceTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<FinanceData> groupId={groupId} tab="finance">
      {(d) => (
        <>
          <StatGrid>
            <StatCard label="Hisoblangan (sof)" value={`${fmtMoney(d.netCharged)} so'm`} tone="primary" hint={`${d.chargesCount} ta hisob-kitob`} />
            <StatCard label="Guruhga belgilangan to'lovlar" value={`${fmtMoney(d.paymentsTagged)} so'm`} tone="success" colorValue hint={`${d.paymentsCount} ta to'lov`} />
            <StatCard label="Qarzdorlar" value={`${d.debtors} / ${d.students}`} tone="warning" colorValue />
            <StatCard label="Jami qarz" value={`${fmtMoney(d.debt)} so'm`} tone="danger" colorValue />
          </StatGrid>
          <p className="text-xs text-muted">
            Qaytarilgan hisob-kitoblar: {fmtMoney(d.chargeRefunds)} so&apos;m. Qarz — shu guruh o&apos;quvchilarining umumiy balansi bo&apos;yicha
            (to&apos;lovlar o&apos;quvchi balansiga tushadi, guruhga belgilash faqat hisobot uchun).
          </p>
        </>
      )}
    </TabFrame>
  );
}

interface HistoryData {
  items: { id: string; action: string; summary: string | null; actorName: string | null; createdAt: string }[];
}

function HistoryTab({ groupId }: { groupId: string }) {
  return (
    <TabFrame<HistoryData> groupId={groupId} tab="history">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Tarix bo'sh" description="Guruh bo'yicha hali o'zgarishlar qayd etilmagan." />
        ) : (
          <Card title="So'nggi o'zgarishlar">
            <ul className="divide-y divide-border-subtle">
              {d.items.map((r) => (
                <li key={r.id} className="px-5 py-3 text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <span className="text-fg break-words min-w-0">{r.summary || r.action}</span>
                  <span className="text-xs text-muted shrink-0">
                    {r.actorName ?? 'Tizim'} · {fmtIsoDate(r.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )
      }
    </TabFrame>
  );
}

// ---------------------------------------------------------------------------
// Asosiy ko'rinish
// ---------------------------------------------------------------------------

const OCC_STATUS: Record<Occurrence['status'], { label: string; tone: Tone }> = {
  SCHEDULED: { label: 'Rejada', tone: 'success' },
  CANCELLED: { label: 'Bekor', tone: 'danger' },
  HOLIDAY: { label: 'Bayram', tone: 'warning' },
  MOVED: { label: "Ko'chirilgan", tone: 'neutral' },
};

function weekdayName(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return WEEKDAY_NAMES[d === 0 ? 7 : d] ?? '';
}

export default function GroupProfileView({ groupId, initialTab }: { groupId: string; initialTab?: string }) {
  const { loading, data, error } = useGroupData<Overview>(groupId, null);
  const [picked, setPicked] = useState<TabId | null>(null);

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link href="/dashboard/groups" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ArrowLeft className="w-4 h-4" aria-hidden /> Guruhlar
        </Link>
        <ErrorBox>{error || 'Guruh topilmadi'}</ErrorBox>
      </div>
    );
  }

  const { group: g, occupancy: occ, tabs } = data;
  const ids = tabs.map((t) => t.id);
  const wanted = (picked ?? initialTab) as TabId | undefined;
  const tab: TabId | null = wanted && ids.includes(wanted) ? wanted : (ids[0] ?? null);

  return (
    <div className="space-y-5">
      <Link href="/dashboard/groups" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="w-4 h-4" aria-hidden /> Guruhlar
      </Link>

      <header className="bg-surface rounded-2xl border border-border shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-fg break-words">{g.name}</h1>
            <p className="text-sm text-muted mt-0.5">
              {g.course?.name ?? 'Kurssiz'}
              {g.branch ? ` · ${g.branch.name}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[g.academicStatus]}>{GROUP_STATUS_LABELS[g.academicStatus]}</Badge>
            {!g.isActive && g.academicStatus !== 'GRADUATED' && <Badge tone="neutral">Arxivda</Badge>}
            <Link
              href="/dashboard/schedule"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <CalendarDays className="w-4 h-4" aria-hidden /> Dars jadvali
            </Link>
          </div>
        </div>

        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
          <div>
            <dt className="text-xs font-medium text-muted">Jadval</dt>
            <dd className="text-fg">{g.scheduleText || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">O&apos;qituvchi</dt>
            <dd className="text-fg">
              {g.teacher?.fullName ?? '—'}
              {g.assistantTeacher ? ` (yordamchi: ${g.assistantTeacher.fullName})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Xona</dt>
            <dd className="text-fg">{g.room?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Davr</dt>
            <dd className="text-fg">
              {g.startDate || g.endDate ? `${fmtDate(g.startDate)} — ${fmtDate(g.endDate)}` : 'Muddati belgilanmagan'}
              {g.graduatedOn ? ` (yakunlangan: ${fmtDate(g.graduatedOn)})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Bandlik</dt>
            <dd className="text-fg">
              {occ.count}
              {occ.capacity ? ` / ${occ.capacity} (${occ.percent}%)` : ' o\'quvchi'}
              {occ.full && <span className="ml-2 text-danger-ink font-medium">to&apos;lgan</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Kutish ro&apos;yxati</dt>
            <dd className="text-fg">{data.waitlistCount}</dd>
          </div>
        </dl>
        {occ.capacity ? (
          <div
            className="h-2 rounded-full bg-surface-3 overflow-hidden"
            role="progressbar"
            aria-label="Guruh bandligi"
            aria-valuenow={occ.percent ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={`h-full ${occ.full ? 'bg-danger' : 'bg-primary'}`} style={{ width: `${occ.percent ?? 0}%` }} />
          </div>
        ) : null}
      </header>

      <Card title="Yaqin 14 kundagi darslar">
        {data.upcoming.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">Yaqin kunlarda dars yo&apos;q.</p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {data.upcoming.map((o) => {
              const st = OCC_STATUS[o.status];
              return (
                <li key={`${o.date}-${o.start}-${o.exceptionId ?? 'r'}`} className="px-5 py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-fg tabular-nums">
                    {fmtDate(o.date)} <span className="text-muted font-normal">{weekdayName(o.date)}</span>
                  </span>
                  <span className="tabular-nums text-fg-2">
                    {o.start}–{o.end}
                  </span>
                  <Badge tone={st.tone}>{st.label}</Badge>
                  {o.kind !== 'REGULAR' && <Badge tone="info">{EXCEPTION_LABELS[o.kind]}</Badge>}
                  {o.replaced && <Badge tone="warning">{EXCEPTION_LABELS.REPLACEMENT}</Badge>}
                  {o.note && <span className="text-xs text-muted">{o.note}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {tab && (
        <>
          <Tabs
            items={tabs.map((t) => ({ value: t.id, label: t.label }))}
            value={tab}
            onChange={setPicked}
            label="Guruh bo'limlari"
            idPrefix={PREFIX}
            controlsPanels
          />
          <div role="tabpanel" id={tabPanelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)} tabIndex={0} className="outline-none">
            {tab === 'students' && <StudentsTab groupId={groupId} />}
            {tab === 'attendance' && <AttendanceTab groupId={groupId} />}
            {tab === 'grades' && <GradesTab groupId={groupId} />}
            {tab === 'homework' && <HomeworkTab groupId={groupId} />}
            {tab === 'online-tests' && <OnlineTestsTab groupId={groupId} />}
            {tab === 'discounts' && <DiscountsTab groupId={groupId} />}
            {tab === 'finance' && <FinanceTab groupId={groupId} />}
            {tab === 'history' && <HistoryTab groupId={groupId} />}
            {(tab === 'exams' || tab === 'points') && <PlaceholderTab groupId={groupId} tab={tab} />}
          </div>
        </>
      )}
    </div>
  );
}
