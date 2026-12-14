import Link from 'next/link';
import type { PaymentMethod } from '@prisma/client';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  GraduationCap,
  Megaphone,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

export interface FinanceDashboardProps {
  centerName: string;
  branchName: string;
  userName: string;
  roleLabel: string;
  month: string;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
  debtorsCount: number;
  totalDebt: number;
  monthlySeries: { month: string; label: string; income: number; expense: number }[];
  topDebtors: { id: string; fullName: string; phone: string | null; debt: number }[];
  recentPayments: {
    id: string;
    amount: number;
    method: PaymentMethod;
    paidAt: string;
    studentName: string;
  }[];
  counts: {
    students: number;
    teachers: number;
    groups: number;
    newLeads: number;
  };
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Naqd',
  CARD: 'Karta',
  PAYME: 'Payme',
  CLICK: 'Click',
  TRANSFER: "O'tkazma",
};

function fmt(n: number) {
  return n.toLocaleString('ru-RU');
}

export default function FinanceDashboard(props: FinanceDashboardProps) {
  const maxBar = Math.max(
    1,
    ...props.monthlySeries.flatMap((m) => [m.income, m.expense])
  );

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 rounded-2xl p-6 sm:p-7 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-blue-200 text-xs sm:text-sm font-medium">
            {props.centerName} &bull; {props.branchName} &bull; {props.roleLabel}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            Moliyaviy boshqaruv paneli
          </h1>
          <p className="text-slate-300 text-sm mt-1">
            Salom, {props.userName}! {props.month} oyi bo&apos;yicha markazning asosiy moliyaviy ko&apos;rsatkichlari.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/dashboard/finance"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-success hover:bg-success-hover text-white text-sm font-semibold transition shadow-sm"
          >
            <Wallet className="w-4 h-4" />
            Moliya bo&apos;limi
          </Link>
          <Link
            href="/dashboard/users"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold transition border border-white/15"
          >
            <Users className="w-4 h-4" />
            Foydalanuvchilar
          </Link>
        </div>
      </div>

      {/* 4 ta asosiy moliyaviy KPI karta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={`Oylik kirim (${props.month})`}
          value={<>{fmt(props.totalIncome)} <span className="text-sm font-medium">so&apos;m</span></>}
          icon={<ArrowDownLeft />}
          tone="success"
          colorValue
          hint="Joriy oyda tushgan to'lovlar"
        />
        <StatCard
          label={`Oylik chiqim (${props.month})`}
          value={<>{fmt(props.totalExpense)} <span className="text-sm font-medium">so&apos;m</span></>}
          icon={<ArrowUpRight />}
          tone="danger"
          colorValue
          hint="Ish haqi, ijara va boshqa xarajatlar"
        />
        <StatCard
          label="Sof foyda"
          value={<>{fmt(props.netProfit)} <span className="text-sm font-medium">so&apos;m</span></>}
          icon={<TrendingUp />}
          tone={props.netProfit >= 0 ? 'primary' : 'danger'}
          colorValue={props.netProfit < 0}
          hint="Kirim minus chiqim"
        />
        <StatCard
          label={`Qarzdorlik (${props.debtorsCount} ta)`}
          value={<>{fmt(props.totalDebt)} <span className="text-sm font-medium">so&apos;m</span></>}
          icon={<AlertCircle />}
          tone="warning"
          colorValue
          hint="Manfiy balansli o'quvchilar jami qarzi"
        />
      </div>

      {/* 6 oylik moliyaviy dinamika + Markaz qisqacha statistikasi */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-bold text-fg flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-primary-ink" />
                Oxirgi 6 oylik moliyaviy dinamika
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Kirim va chiqimlar taqqoslanishi
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <span className="flex items-center gap-1.5 text-success-ink">
                <span className="w-2.5 h-2.5 rounded-sm bg-success" />
                Kirim
              </span>
              <span className="flex items-center gap-1.5 text-danger-ink">
                <span className="w-2.5 h-2.5 rounded-sm bg-danger" />
                Chiqim
              </span>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4 border-b border-border-subtle pb-2">
            {props.monthlySeries.map((m) => {
              const incH = Math.max(6, Math.round((m.income / maxBar) * 100));
              const expH = Math.max(6, Math.round((m.expense / maxBar) * 100));
              return (
                <div key={m.month} className="flex flex-col items-center h-full justify-end group">
                  <div className="flex items-end gap-1.5 w-full justify-center h-36">
                    <div
                      title={`Kirim: ${fmt(m.income)} so'm`}
                      style={{ height: `${m.income === 0 ? 4 : incH}%` }}
                      className="w-4 sm:w-5 rounded-t-md bg-success/90 group-hover:bg-success transition-all"
                    />
                    <div
                      title={`Chiqim: ${fmt(m.expense)} so'm`}
                      style={{ height: `${m.expense === 0 ? 4 : expH}%` }}
                      className="w-4 sm:w-5 rounded-t-md bg-danger/90 group-hover:bg-danger transition-all"
                    />
                  </div>
                  <span className="text-[11px] font-medium text-muted mt-2">
                    {m.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Markaz operatsion ko'rsatkichlari */}
        <div className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-fg mb-4">
              Markaz ko&apos;rsatkichlari
            </h2>
            <div className="space-y-3">
              <Link
                href="/dashboard/users"
                className="flex items-center justify-between p-3 rounded-xl bg-surface-2 hover:bg-primary-soft/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-fg-2">
                  <Users className="w-4 h-4 text-primary-ink" />
                  Aktiv o&apos;quvchilar
                </span>
                <span className="text-base font-bold text-fg">
                  {props.counts.students}
                </span>
              </Link>
              <Link
                href="/dashboard/groups"
                className="flex items-center justify-between p-3 rounded-xl bg-surface-2 hover:bg-primary-soft/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-fg-2">
                  <GraduationCap className="w-4 h-4 text-primary-ink" />
                  Faol guruhlar
                </span>
                <span className="text-base font-bold text-fg">
                  {props.counts.groups}
                </span>
              </Link>
              <Link
                href="/dashboard/users"
                className="flex items-center justify-between p-3 rounded-xl bg-surface-2 hover:bg-primary-soft/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-fg-2">
                  <Users className="w-4 h-4 text-success-ink" />
                  O&apos;qituvchilar
                </span>
                <span className="text-base font-bold text-fg">
                  {props.counts.teachers}
                </span>
              </Link>
              <Link
                href="/dashboard/leads"
                className="flex items-center justify-between p-3 rounded-xl bg-surface-2 hover:bg-primary-soft/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-fg-2">
                  <Megaphone className="w-4 h-4 text-warning-ink" />
                  Yangi lidlar
                </span>
                <span className="text-base font-bold text-fg">
                  {props.counts.newLeads}
                </span>
              </Link>
            </div>
          </div>
          <Link
            href="/dashboard/finance"
            className="mt-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-primary-ink hover:text-primary-ink"
          >
            Barcha moliyaviy hisobotlar <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Qarzdorlar va oxirgi to'lovlar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h3 className="font-bold text-fg text-sm sm:text-base">
              Top qarzdor o&apos;quvchilar (balans bo&apos;yicha)
            </h3>
            <Link
              href="/dashboard/debtors"
              className="text-xs font-semibold text-primary-ink hover:underline"
            >
              Hammasi
            </Link>
          </div>
          {props.topDebtors.length === 0 ? (
            <EmptyState compact title={<>Qarzdor o&apos;quvchilar yo&apos;q.</>} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {props.topDebtors.map((d) => (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fg">{d.fullName}</p>
                    <p className="text-xs text-muted">{d.phone || 'Telefon yo\'q'}</p>
                  </div>
                  <span className="text-sm font-bold text-danger-ink">
                    -{fmt(d.debt)} so&apos;m
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h3 className="font-bold text-fg text-sm sm:text-base">
              Oxirgi tushgan to&apos;lovlar
            </h3>
            <Link
              href="/dashboard/finance"
              className="text-xs font-semibold text-primary-ink hover:underline"
            >
              To&apos;lov qo&apos;shish
            </Link>
          </div>
          {props.recentPayments.length === 0 ? (
            <EmptyState compact title={<>Hali to&apos;lovlar kiritilmagan.</>} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {props.recentPayments.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fg">{p.studentName}</p>
                    <p className="text-xs text-muted">
                      {METHOD_LABELS[p.method]} &bull; {p.paidAt}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-success-ink">
                    +{fmt(p.amount)} so&apos;m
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
