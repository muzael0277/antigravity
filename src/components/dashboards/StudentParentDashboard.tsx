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
  PRESENT: { label: 'Keldi', cls: 'bg-emerald-50 text-emerald-700' },
  LATE: { label: 'Kechikdi', cls: 'bg-amber-50 text-amber-700' },
  ABSENT: { label: 'Kelmadi', cls: 'bg-rose-50 text-rose-700' },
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
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-emerald-700 hover:bg-emerald-50 text-sm font-semibold transition shrink-0"
        >
          To&apos;liq kundalik
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Guruhlar</span>
          <p className="text-2xl font-bold text-slate-900 mt-2 flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-teal-600" />
            {props.groupsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Davomat</span>
          <p className="text-2xl font-bold text-emerald-600 mt-2 flex items-center gap-2">
            <CalendarCheck className="w-5 h-5" />
            {props.attendanceRate}%
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">O&apos;rtacha ball (1–10)</span>
          <p className="text-2xl font-bold text-amber-600 mt-2 flex items-center gap-2">
            <Star className="w-5 h-5" />
            {props.avgScore !== null ? props.avgScore.toFixed(1) : '—'}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Balans</span>
          <p
            className={`text-xl font-bold mt-2 flex items-center gap-1.5 ${
              props.balance < 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            <AlertCircle className="w-5 h-5 shrink-0" />
            {props.balance.toLocaleString('ru-RU')} so&apos;m
          </p>
          <p className={`text-xs mt-1 ${props.balance < 0 ? 'text-rose-500 font-semibold' : 'text-slate-400'}`}>
            {props.balance < 0 ? 'Qarzi bor' : "Qarz yo'q"}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-teal-600" />
            Oxirgi darslar va baholar
          </h2>
          <Link href={portalHref} className="text-xs font-semibold text-blue-600 hover:underline">
            Barchasi
          </Link>
        </div>
        {props.recentLessons.length === 0 ? (
          <p className="p-6 text-sm text-slate-400 text-center">
            Hali dars natijalari kiritilmagan.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {props.recentLessons.map((r) => (
              <div key={r.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    {r.groupName} {r.topic ? `• ${r.topic}` : ''}
                  </p>
                  <p className="text-xs text-slate-400">{r.lessonDate}</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_LABELS[r.status].cls}`}>
                    {STATUS_LABELS[r.status].label}
                  </span>
                  {r.score !== null && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                      {r.score}/10
                    </span>
                  )}
                  {r.homeworkGrade && (
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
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
