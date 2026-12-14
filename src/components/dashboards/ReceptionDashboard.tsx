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
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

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
      <div className="bg-gradient-to-r from-cyan-700 to-blue-700 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface text-info-ink hover:bg-info-soft text-sm font-semibold transition"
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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={<>Aktiv o&apos;quvchilar</>}
          value={props.studentsCount}
          icon={<Users />}
          tone="primary"
        />
        <StatCard
          label={<>Faol guruhlar</>}
          value={props.groupsCount}
          icon={<GraduationCap />}
          tone="primary"
        />
        <StatCard
          label={<>Yangi lidlar</>}
          value={props.newLeadsCount}
          icon={<Megaphone />}
          tone="info"
          colorValue
        />
        <StatCard
          label={<>Qarzdorlar ({props.debtorsCount} ta)</>}
          value={<>{props.totalDebt.toLocaleString('ru-RU')} so&apos;m</>}
          icon={<AlertCircle />}
          tone="warning"
          colorValue
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h2 className="font-bold text-fg">Guruhlar jadvali</h2>
            <Link href="/dashboard/groups" className="text-xs font-semibold text-primary-ink hover:underline">
              Hammasi
            </Link>
          </div>
          {props.todayGroups.length === 0 ? (
            <EmptyState compact title={<>Hali guruhlar yo&apos;q.</>} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {props.todayGroups.map((g) => (
                <div key={g.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fg">
                      {g.name} &bull; <span className="text-muted font-normal">{g.courseName}</span>
                    </p>
                    <p className="text-xs text-muted">
                      Ustoz: {g.teacherName} {g.roomName ? `• ${g.roomName}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-fg-2 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {g.startTime}–{g.endTime}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h2 className="font-bold text-fg">Bog&apos;lanish kerak bo&apos;lgan yangi lidlar</h2>
            <Link href="/dashboard/leads" className="text-xs font-semibold text-primary-ink hover:underline">
              Lidlar bo&apos;limi
            </Link>
          </div>
          {props.newLeads.length === 0 ? (
            <EmptyState compact title={<>Yangi lidlar yo&apos;q.</>} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {props.newLeads.map((l) => (
                <div key={l.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fg">{l.fullName}</p>
                    <p className="text-xs text-muted">{l.courseName || 'Kurs ko\'rsatilmagan'}</p>
                  </div>
                  <span className="text-xs font-semibold text-primary-ink">{l.phone}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
