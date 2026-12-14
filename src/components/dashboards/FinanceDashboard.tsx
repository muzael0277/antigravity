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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition shadow-sm"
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
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Oylik kirim ({props.month})
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownLeft className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-emerald-600 mt-3">
            {fmt(props.totalIncome)} <span className="text-sm font-medium">so&apos;m</span>
          </p>
          <p className="text-xs text-slate-400 mt-1">Joriy oyda tushgan to&apos;lovlar</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Oylik chiqim ({props.month})
            </span>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-rose-600 mt-3">
            {fmt(props.totalExpense)} <span className="text-sm font-medium">so&apos;m</span>
          </p>
          <p className="text-xs text-slate-400 mt-1">Ish haqi, ijara va boshqa xarajatlar</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Sof foyda
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <p
            className={`text-2xl sm:text-3xl font-bold mt-3 ${
              props.netProfit >= 0 ? 'text-blue-600' : 'text-rose-600'
            }`}
          >
            {fmt(props.netProfit)} <span className="text-sm font-medium">so&apos;m</span>
          </p>
          <p className="text-xs text-slate-400 mt-1">Kirim minus chiqim</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Qarzdorlik ({props.debtorsCount} ta)
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-3">
            {fmt(props.totalDebt)} <span className="text-sm font-medium">so&apos;m</span>
          </p>
          <p className="text-xs text-slate-400 mt-1">Manfiy balansli o&apos;quvchilar jami qarzi</p>
        </div>
      </div>

      {/* 6 oylik moliyaviy dinamika + Markaz qisqacha statistikasi */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-blue-600" />
                Oxirgi 6 oylik moliyaviy dinamika
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kirim va chiqimlar taqqoslanishi
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <span className="flex items-center gap-1.5 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Kirim
              </span>
              <span className="flex items-center gap-1.5 text-rose-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-400" />
                Chiqim
              </span>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4 border-b border-slate-100 pb-2">
            {props.monthlySeries.map((m) => {
              const incH = Math.max(6, Math.round((m.income / maxBar) * 100));
              const expH = Math.max(6, Math.round((m.expense / maxBar) * 100));
              return (
                <div key={m.month} className="flex flex-col items-center h-full justify-end group">
                  <div className="flex items-end gap-1.5 w-full justify-center h-36">
                    <div
                      title={`Kirim: ${fmt(m.income)} so'm`}
                      style={{ height: `${m.income === 0 ? 4 : incH}%` }}
                      className="w-4 sm:w-5 rounded-t-md bg-emerald-500/90 group-hover:bg-emerald-600 transition-all"
                    />
                    <div
                      title={`Chiqim: ${fmt(m.expense)} so'm`}
                      style={{ height: `${m.expense === 0 ? 4 : expH}%` }}
                      className="w-4 sm:w-5 rounded-t-md bg-rose-400/90 group-hover:bg-rose-500 transition-all"
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 mt-2">
                    {m.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Markaz operatsion ko'rsatkichlari */}
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-4">
              Markaz ko&apos;rsatkichlari
            </h2>
            <div className="space-y-3">
              <Link
                href="/dashboard/users"
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                  <Users className="w-4 h-4 text-blue-600" />
                  Aktiv o&apos;quvchilar
                </span>
                <span className="text-base font-bold text-slate-900">
                  {props.counts.students}
                </span>
              </Link>
              <Link
                href="/dashboard/groups"
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                  <GraduationCap className="w-4 h-4 text-indigo-600" />
                  Faol guruhlar
                </span>
                <span className="text-base font-bold text-slate-900">
                  {props.counts.groups}
                </span>
              </Link>
              <Link
                href="/dashboard/users"
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                  <Users className="w-4 h-4 text-emerald-600" />
                  O&apos;qituvchilar
                </span>
                <span className="text-base font-bold text-slate-900">
                  {props.counts.teachers}
                </span>
              </Link>
              <Link
                href="/dashboard/leads"
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                  <Megaphone className="w-4 h-4 text-amber-600" />
                  Yangi lidlar
                </span>
                <span className="text-base font-bold text-slate-900">
                  {props.counts.newLeads}
                </span>
              </Link>
            </div>
          </div>
          <Link
            href="/dashboard/finance"
            className="mt-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700"
          >
            Barcha moliyaviy hisobotlar <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Qarzdorlar va oxirgi to'lovlar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base">
              Top qarzdor o&apos;quvchilar (balans bo&apos;yicha)
            </h3>
            <Link
              href="/dashboard/debtors"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Hammasi
            </Link>
          </div>
          {props.topDebtors.length === 0 ? (
            <p className="p-6 text-sm text-slate-400 text-center">
              Qarzdor o&apos;quvchilar yo&apos;q.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {props.topDebtors.map((d) => (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{d.fullName}</p>
                    <p className="text-xs text-slate-400">{d.phone || 'Telefon yo\'q'}</p>
                  </div>
                  <span className="text-sm font-bold text-rose-600">
                    -{fmt(d.debt)} so&apos;m
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base">
              Oxirgi tushgan to&apos;lovlar
            </h3>
            <Link
              href="/dashboard/finance"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              To&apos;lov qo&apos;shish
            </Link>
          </div>
          {props.recentPayments.length === 0 ? (
            <p className="p-6 text-sm text-slate-400 text-center">
              Hali to&apos;lovlar kiritilmagan.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {props.recentPayments.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{p.studentName}</p>
                    <p className="text-xs text-slate-400">
                      {METHOD_LABELS[p.method]} &bull; {p.paidAt}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-emerald-600">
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
