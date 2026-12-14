import Link from 'next/link';
import type { LeadSource, LeadStatus } from '@prisma/client';
import { ArrowRight, Megaphone, Sparkles, TrendingUp, UserCheck } from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

export interface MarketerDashboardProps {
  centerName: string;
  userName: string;
  totalLeads: number;
  newLeads: number;
  trialLeads: number;
  enrolledLeads: number;
  bySource: { source: LeadSource; count: number }[];
  recentLeads: {
    id: string;
    fullName: string;
    phone: string;
    courseName: string | null;
    source: LeadSource;
    status: LeadStatus;
  }[];
}

const SOURCE_LABELS: Record<LeadSource, string> = {
  INSTAGRAM: 'Instagram',
  TELEGRAM: 'Telegram',
  PHONE: 'Telefon',
  REFERRAL: 'Tavsiya',
  OTHER: 'Boshqa',
};

const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'Yangi',
  CONTACTED: "Bog'lanildi",
  TRIAL: 'Sinov darsi',
  ENROLLED: "O'quvchi bo'ldi",
  LOST: 'Rad etildi',
};

export default function MarketerDashboard(props: MarketerDashboardProps) {
  const conversion =
    props.totalLeads > 0
      ? Math.round((props.enrolledLeads / props.totalLeads) * 100)
      : 0;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="bg-gradient-to-r from-purple-600 to-indigo-600 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-purple-100 text-xs sm:text-sm font-medium">
            {props.centerName} &bull; Marketolog kabineti
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            Salom, {props.userName}!
          </h1>
          <p className="text-purple-100 text-sm mt-1">
            Lidlar oqimi, reklama manbalari va konversiya ko&apos;rsatkichlari.
          </p>
        </div>
        <Link
          href="/dashboard/leads"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-surface text-primary-ink hover:bg-primary-soft text-sm font-semibold transition shrink-0"
        >
          <Megaphone className="w-4 h-4" />
          Lidlar (Kanban)
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={<>Jami lidlar</>}
          value={props.totalLeads}
          tone="neutral"
        />
        <StatCard
          label={<>Yangi (javob kutmoqda)</>}
          value={props.newLeads}
          icon={<Sparkles />}
          tone="primary"
          colorValue
        />
        <StatCard
          label={<>Sinov darsidagilar</>}
          value={props.trialLeads}
          tone="primary"
          colorValue
        />
        <StatCard
          label={<>Konversiya</>}
          value={<>{conversion}%</>}
          icon={<TrendingUp />}
          tone="success"
          colorValue
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm">
          <h2 className="font-bold text-fg mb-4">Manbalar bo&apos;yicha lidlar</h2>
          <div className="space-y-3">
            {props.bySource.map((s) => {
              const pct =
                props.totalLeads > 0 ? Math.round((s.count / props.totalLeads) * 100) : 0;
              return (
                <div key={s.source}>
                  <div className="flex justify-between text-xs font-medium text-fg-2 mb-1">
                    <span>{SOURCE_LABELS[s.source]}</span>
                    <span>
                      {s.count} ta ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-3 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-primary"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h2 className="font-bold text-fg flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-primary-ink" />
              Oxirgi kelgan lidlar
            </h2>
            <Link
              href="/dashboard/leads"
              className="text-xs font-semibold text-primary-ink hover:underline flex items-center gap-1"
            >
              Hammasi <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {props.recentLeads.length === 0 ? (
            <EmptyState compact title={<>Hali lidlar yo&apos;q.</>} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {props.recentLeads.map((l) => (
                <div key={l.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fg">{l.fullName}</p>
                    <p className="text-xs text-muted">
                      {l.phone} {l.courseName ? `• ${l.courseName}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-surface-3 text-fg-2">
                    {STATUS_LABELS[l.status]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
