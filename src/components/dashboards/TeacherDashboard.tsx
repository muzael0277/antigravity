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
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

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
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-surface text-primary-ink hover:bg-primary-soft text-sm font-semibold transition shrink-0"
        >
          <ClipboardCheck className="w-4 h-4" />
          Davomat belgilash
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={<>Mening guruhlarim</>}
          value={props.groupsCount}
          icon={<GraduationCap />}
          tone="primary"
        />
        <StatCard
          label={<>Jami o&apos;quvchilarim</>}
          value={props.studentsCount}
          icon={<Users />}
          tone="primary"
        />
        <StatCard
          label={<>Bugungi davomat</>}
          value={<>{props.markedTodayCount}/{props.groupsCount}</>}
          icon={<CheckCircle2 />}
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
      </div>

      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
          <h2 className="font-bold text-fg">Guruhlarim va bugungi holat</h2>
          <Link
            href="/dashboard/groups"
            className="text-xs font-semibold text-primary-ink hover:underline flex items-center gap-1"
          >
            Batafsil <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {props.groups.length === 0 ? (
          <EmptyState compact title={<>Sizga hali guruh biriktirilmagan.</>} />
        ) : (
          <div className="divide-y divide-border-subtle">
            {props.groups.map((g) => (
              <div
                key={g.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-fg">{g.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-surface-3 text-fg-2">
                      {g.courseName}
                    </span>
                  </div>
                  <p className="text-xs text-muted mt-1 flex flex-wrap items-center gap-3">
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
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-success-soft text-success-ink">
                      Bugun belgilandi
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-warning-soft text-warning-ink">
                      Belgilanmagan
                    </span>
                  )}
                  <Link
                    href="/dashboard/attendance"
                    className="px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition"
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
