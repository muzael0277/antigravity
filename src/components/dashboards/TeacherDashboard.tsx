import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Star,
  Users,
} from 'lucide-react';

export interface TeacherDashboardProps {
  centerName: string;
  userName: string;
  today: string;
  groupsCount: number;
  studentsCount: number;
  markedTodayCount: number;
  avgScore: number | null;
  groups: {
    id: string;
    name: string;
    courseName: string;
    daysOfWeek: string;
    startTime: string;
    endTime: string;
    roomName: string | null;
    studentsCount: number;
    markedToday: boolean;
  }[];
}

export default function TeacherDashboard(props: TeacherDashboardProps) {
  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="bg-gradient-to-r from-indigo-600 to-blue-600 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-indigo-100 text-xs sm:text-sm font-medium">
            {props.centerName} &bull; O&apos;qituvchi kabineti &bull; {props.today}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            Salom, {props.userName}!
          </h1>
          <p className="text-indigo-100 text-sm mt-1">
            Sizning guruhlaringiz, bugungi darslar va davomat holati.
          </p>
        </div>
        <Link
          href="/dashboard/attendance"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 text-sm font-semibold transition shrink-0"
        >
          <ClipboardCheck className="w-4 h-4" />
          Davomat belgilash
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Mening guruhlarim</span>
          <p className="text-2xl font-bold text-slate-900 mt-2 flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-600" />
            {props.groupsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Jami o&apos;quvchilarim</span>
          <p className="text-2xl font-bold text-slate-900 mt-2 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600" />
            {props.studentsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Bugungi davomat</span>
          <p className="text-2xl font-bold text-emerald-600 mt-2 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            {props.markedTodayCount}/{props.groupsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">O&apos;rtacha ball (1–10)</span>
          <p className="text-2xl font-bold text-amber-600 mt-2 flex items-center gap-2">
            <Star className="w-5 h-5" />
            {props.avgScore !== null ? props.avgScore.toFixed(1) : '—'}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-900">Guruhlarim va bugungi holat</h2>
          <Link
            href="/dashboard/groups"
            className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
          >
            Batafsil <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {props.groups.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-400">
            Sizga hali guruh biriktirilmagan.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {props.groups.map((g) => (
              <div
                key={g.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-slate-900">{g.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {g.courseName}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {g.daysOfWeek} &bull; {g.startTime}–{g.endTime}
                    </span>
                    {g.roomName && <span>Xona: {g.roomName}</span>}
                    <span>{g.studentsCount} ta o&apos;quvchi</span>
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {g.markedToday ? (
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700">
                      Bugun belgilandi
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-amber-50 text-amber-700">
                      Belgilanmagan
                    </span>
                  )}
                  <Link
                    href="/dashboard/attendance"
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                  >
                    Jurnal
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
