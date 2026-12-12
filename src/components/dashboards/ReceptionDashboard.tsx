import Link from 'next/link';
import {
  AlertCircle,
  Clock,
  GraduationCap,
  Megaphone,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';

export interface ReceptionDashboardProps {
  centerName: string;
  userName: string;
  studentsCount: number;
  groupsCount: number;
  newLeadsCount: number;
  debtorsCount: number;
  totalDebt: number;
  todayGroups: {
    id: string;
    name: string;
    courseName: string;
    teacherName: string;
    startTime: string;
    endTime: string;
    roomName: string | null;
  }[];
  newLeads: {
    id: string;
    fullName: string;
    phone: string;
    courseName: string | null;
  }[];
}

export default function ReceptionDashboard(props: ReceptionDashboardProps) {
  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="bg-gradient-to-r from-cyan-600 to-blue-600 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-cyan-100 text-xs sm:text-sm font-medium">
            {props.centerName} &bull; Qabulxona (Reception)
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            Salom, {props.userName}!
          </h1>
          <p className="text-cyan-100 text-sm mt-1">
            Yangi o&apos;quvchilar, to&apos;lovlar, guruh jadvali va qo&apos;ng&apos;iroq kutayotgan lidlar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/dashboard/users"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-cyan-700 hover:bg-cyan-50 text-sm font-semibold transition"
          >
            <UserPlus className="w-4 h-4" />
            O&apos;quvchi qo&apos;shish
          </Link>
          <Link
            href="/dashboard/finance"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold transition border border-white/20"
          >
            <Wallet className="w-4 h-4" />
            To&apos;lov qabul qilish
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Aktiv o&apos;quvchilar</span>
          <p className="text-2xl font-bold text-slate-900 mt-2 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600" />
            {props.studentsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Faol guruhlar</span>
          <p className="text-2xl font-bold text-slate-900 mt-2 flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-600" />
            {props.groupsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Yangi lidlar</span>
          <p className="text-2xl font-bold text-cyan-600 mt-2 flex items-center gap-2">
            <Megaphone className="w-5 h-5" />
            {props.newLeadsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-medium text-slate-500">
            Qarzdorlar ({props.debtorsCount} ta)
          </span>
          <p className="text-xl font-bold text-amber-600 mt-2 flex items-center gap-1.5">
            <AlertCircle className="w-5 h-5 shrink-0" />
            {props.totalDebt.toLocaleString('ru-RU')} so&apos;m
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-bold text-slate-900">Guruhlar jadvali</h2>
            <Link href="/dashboard/groups" className="text-xs font-semibold text-blue-600 hover:underline">
              Hammasi
            </Link>
          </div>
          {props.todayGroups.length === 0 ? (
            <p className="p-6 text-sm text-slate-400 text-center">Hali guruhlar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {props.todayGroups.map((g) => (
                <div key={g.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      {g.name} &bull; <span className="text-slate-500 font-normal">{g.courseName}</span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Ustoz: {g.teacherName} {g.roomName ? `• ${g.roomName}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-600 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {g.startTime}–{g.endTime}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-bold text-slate-900">Bog&apos;lanish kerak bo&apos;lgan yangi lidlar</h2>
            <Link href="/dashboard/leads" className="text-xs font-semibold text-blue-600 hover:underline">
              Lidlar bo&apos;limi
            </Link>
          </div>
          {props.newLeads.length === 0 ? (
            <p className="p-6 text-sm text-slate-400 text-center">Yangi lidlar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {props.newLeads.map((l) => (
                <div key={l.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{l.fullName}</p>
                    <p className="text-xs text-slate-400">{l.courseName || 'Kurs ko\'rsatilmagan'}</p>
                  </div>
                  <span className="text-xs font-semibold text-blue-600">{l.phone}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
