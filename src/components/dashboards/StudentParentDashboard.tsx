import Link from 'next/link';
import type { AttendanceStatus, HomeworkGrade } from '@prisma/client';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  GraduationCap,
  Star,
} from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

export interface StudentParentDashboardProps {
  isParent: boolean;
  centerName: string;
  userName: string;
  studentName: string | null;
  childrenNames: string[];
  groupsCount: number;
  attendanceRate: number;
  avgScore: number | null;
  /** Balans: to'lovlar - hisoblangan qarzdorliklar (manfiy = qarz) */
  balance: number;
  recentLessons: {
    id: string;
    lessonDate: string;
    groupName: string;
    topic: string | null;
    status: AttendanceStatus;
    score: number | null;
    homeworkGrade: HomeworkGrade | null;
  }[];
}

const STATUS_LABELS: Record<AttendanceStatus, { label: string; cls: string }> = {
  PRESENT: { label: 'Keldi', cls: 'bg-success-soft text-success-ink' },
  LATE: { label: 'Kechikdi', cls: 'bg-warning-soft text-warning-ink' },
  ABSENT: { label: 'Kelmadi', cls: 'bg-danger-soft text-danger-ink' },
};

const HW_LABELS: Record<HomeworkGrade, string> = {
  EXCELLENT: "A'lo",
  GOOD: 'Yaxshi',
  UNSATISFACTORY: 'Qoniqarsiz',
};

export default function StudentParentDashboard(props: StudentParentDashboardProps) {
  const portalHref = props.isParent ? '/dashboard/parent' : '/dashboard/student';

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="bg-gradient-to-r from-emerald-700 to-teal-700 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-emerald-100 text-xs sm:text-sm font-medium">
            {props.centerName} &bull; {props.isParent ? 'Ota-ona kabineti' : "O'quvchi kabineti"}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            Salom, {props.userName}!
          </h1>
          <p className="text-emerald-100 text-sm mt-1">
            {props.isParent
              ? props.studentName
                ? `Farzandingiz ${props.studentName} ning o'zlashtirishi va davomati.`
                : "Sizga hali farzand biriktirilmagan. Administratorga murojaat qiling."
              : "Darslaringiz, baholaringiz (1–10) va uy vazifasi natijalari."}
          </p>
          {props.isParent && props.childrenNames.length > 1 && (
            <p className="text-xs text-emerald-50 mt-1">
              Biriktirilgan farzandlar: {props.childrenNames.join(', ')}
            </p>
          )}
        </div>
        <Link
          href={portalHref}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-surface text-success-ink hover:bg-success-soft text-sm font-semibold transition shrink-0"
        >
          To&apos;liq kundalik
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={<>Guruhlar</>}
          value={props.groupsCount}
          icon={<GraduationCap />}
          tone="success"
        />
        <StatCard
          label={<>Davomat</>}
          value={<>{props.attendanceRate}%</>}
          icon={<CalendarCheck />}
          tone="success"
          colorValue
        />
        <StatCard
          label={<>O&apos;rtacha ball (1–10)</>}
          value={props.avgScore !== null ? props.avgScore.toFixed(1) : '—'}
          icon={<Star />}
          tone="warning"
          colorValue
        />
        <StatCard
          label="Balans"
          value={<>{props.balance.toLocaleString('ru-RU')} so&apos;m</>}
          icon={<AlertCircle />}
          tone={props.balance < 0 ? 'danger' : 'success'}
          colorValue
          hint={props.balance < 0 ? 'Qarzi bor' : "Qarz yo'q"}
        />
      </div>

      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
          <h2 className="font-bold text-fg flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-success-ink" />
            Oxirgi darslar va baholar
          </h2>
          <Link href={portalHref} className="text-xs font-semibold text-primary-ink hover:underline">
            Barchasi
          </Link>
        </div>
        {props.recentLessons.length === 0 ? (
          <EmptyState compact title={<>Hali dars natijalari kiritilmagan.</>} />
        ) : (
          <div className="divide-y divide-border-subtle">
            {props.recentLessons.map((r) => (
              <div key={r.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-fg">
                    {r.groupName} {r.topic ? `• ${r.topic}` : ''}
                  </p>
                  <p className="text-xs text-muted">{r.lessonDate}</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_LABELS[r.status].cls}`}>
                    {STATUS_LABELS[r.status].label}
                  </span>
                  {r.score !== null && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-primary-soft text-primary-ink">
                      {r.score}/10
                    </span>
                  )}
                  {r.homeworkGrade && (
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-primary-soft text-primary-ink">
                      Uy vazifasi: {HW_LABELS[r.homeworkGrade]}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
