'use client';

import { useEffect, useState } from 'react';
import type { PaymentMethod } from '@prisma/client';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  Plus,
  Wallet,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions from '@/components/ui/RowActions';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import { localMonthString } from '@/lib/dates';
import ExcelTools from '@/components/ExcelTools';
import RunChargesButton from '@/components/RunChargesButton';
import Link from 'next/link';

interface PaymentRow {
  id: string;
  amount: number;
  discount: number;
  method: PaymentMethod;
  forMonth: string;
  paidAt: string;
  notes?: string | null;
  refundedAmount?: number;
  student: { id: string; fullName: string };
}

interface ExpenseRow {
  id: string;
  title: string;
  category: string;
  amount: number;
  spentAt: string;
  teacher: { id: string; fullName: string } | null;
}

interface DebtorRow {
  id: string;
  fullName: string;
  phone: string | null;
  debt: number;
}

interface SimplePerson {
  id: string;
  fullName: string;
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Naqd',
  CARD: 'Karta',
  PAYME: 'Payme',
  CLICK: 'Click',
  TRANSFER: "O'tkazma",
};

const CATEGORY_LABELS: Record<string, string> = {
  SALARY: 'Ish haqi',
  RENT: 'Ijara',
  MARKETING: 'Marketing',
  OTHER: 'Boshqa',
};

export default function FinanceManager({ canManage }: { canManage: boolean }) {
  const [month, setMonth] = useState(() => localMonthString());
  const [summary, setSummary] = useState({
    totalIncome: 0,
    totalExpense: 0,
    netProfit: 0,
    debtorsCount: 0,
    totalDebt: 0,
  });
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [debtors, setDebtors] = useState<DebtorRow[]>([]);
  const [students, setStudents] = useState<SimplePerson[]>([]);
  const [teachers, setTeachers] = useState<SimplePerson[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'payments' | 'debtors' | 'expenses'>('payments');
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [saving, setSaving] = useState(false);

  // Payment form state
  const [studentId, setStudentId] = useState('');
  const [amount, setAmount] = useState('');
  const [discount, setDiscount] = useState('0');
  const [method, setMethod] = useState<PaymentMethod>('CASH');

  // Expense form state
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('SALARY');
  const [expAmount, setExpAmount] = useState('');
  const [expTeacherId, setExpTeacherId] = useState('');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyFinance({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setSummary(data.summary);
      setPayments(data.payments || []);
      setExpenses(data.expenses || []);
      setDebtors(data.debtors || []);
      setStudents(data.students || []);
      setTeachers(data.teachers || []);
      if (data.students?.[0]?.id) setStudentId((prev) => prev || data.students[0].id);
      if (data.teachers?.[0]?.id)
        setExpTeacherId((prev) => prev || data.teachers[0].id);
    }
    setLoading(false);
  }

  const [removing, setRemoving] = useState<
    { type: 'payment'; row: PaymentRow } | { type: 'expense'; row: ExpenseRow } | null
  >(null);

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(
      `/api/finance?type=${removing.type}&id=${removing.row.id}`,
      'DELETE'
    );
    if (!ok) return error;
    await loadFinance(month);
  }

  const [editing, setEditing] = useState<
    { type: 'payment'; row: PaymentRow } | { type: 'expense'; row: ExpenseRow } | null
  >(null);

  async function saveEdit(v: FormValues) {
    if (!editing) return;
    const body =
      editing.type === 'payment'
        ? {
            type: 'payment',
            id: editing.row.id,
            studentId: v.studentId,
            amount: v.amount,
            discount: v.discount || 0,
            method: v.method,
            forMonth: v.forMonth,
            notes: v.notes,
          }
        : {
            type: 'expense',
            id: editing.row.id,
            title: v.title,
            category: v.category,
            amount: v.amount,
            teacherId: v.category === 'SALARY' ? v.teacherId : null,
          };
    const { ok, error } = await sendJson('/api/finance', 'PATCH', body);
    if (!ok) return error;
    setEditing(null);
    await loadFinance(month);
  }

  async function loadFinance(selectedMonth = month) {
    setLoading(true);
    applyFinance(await fetchJson(`/api/finance?month=${selectedMonth}`));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(`/api/finance?month=${month}`).then((r) => {
      if (!ignore) applyFinance(r);
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAddPayment(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'payment',
          studentId,
          amount: Number(amount),
          discount: Number(discount || 0),
          method,
          forMonth: month,
        }),
      });
      if (res.ok) {
        setAmount('');
        setDiscount('0');
        setShowPaymentForm(false);
        await loadFinance(month);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'expense',
          title: expTitle,
          category: expCategory,
          amount: Number(expAmount),
          teacherId: expCategory === 'SALARY' ? expTeacherId : null,
        }),
      });
      if (res.ok) {
        setExpTitle('');
        setExpAmount('');
        setShowExpenseForm(false);
        await loadFinance(month);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Wallet className="w-6 h-6 text-blue-600" />
            Moliya va Kassa
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            To&apos;lovlar, qarzdorlar, xarajatlar va o&apos;qituvchilar oyligi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              loadFinance(e.target.value);
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none"
          />
          <ExcelTools
            exports={[
              {
                label: 'Moliya (.xlsx)',
                href: `/api/excel/export?type=finance&month=${month}`,
              },
            ]}
          />
          {canManage && (
            <>
              <RunChargesButton onDone={() => loadFinance(month)} />
              <button
                onClick={() => {
                  setShowPaymentForm((v) => !v);
                  setShowExpenseForm(false);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                To&apos;lov qabul qilish
              </button>
              <button
                onClick={() => {
                  setShowExpenseForm((v) => !v);
                  setShowPaymentForm(false);
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Xarajat / Oylik
              </button>
            </>
          )}
        </div>
      </div>

      {/* Kassa kartochkalari */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            Jami kirim
          </p>
          <p className="text-lg sm:text-2xl font-bold break-words text-emerald-600 mt-2">
            {summary.totalIncome.toLocaleString('ru-RU')} so&apos;m
          </p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <ArrowUpRight className="w-4 h-4 text-rose-600" />
            Jami chiqim
          </p>
          <p className="text-lg sm:text-2xl font-bold break-words text-rose-600 mt-2">
            {summary.totalExpense.toLocaleString('ru-RU')} so&apos;m
          </p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Sof foyda</p>
          <p className="text-lg sm:text-2xl font-bold break-words text-blue-600 mt-2">
            {summary.netProfit.toLocaleString('ru-RU')} so&apos;m
          </p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            Qarzdorlar (hozir)
          </p>
          <p className="text-lg sm:text-2xl font-bold break-words text-amber-600 mt-2">
            {summary.debtorsCount} ta
          </p>
          {summary.totalDebt > 0 && (
            <p className="text-xs text-slate-500 mt-0.5">
              jami {summary.totalDebt.toLocaleString('ru-RU')} so&apos;m
            </p>
          )}
        </div>
      </div>

      {/* To'lov qabul qilish formasi */}
      {showPaymentForm && canManage && (
        <form
          onSubmit={handleAddPayment}
          className="bg-white p-6 rounded-2xl border border-emerald-200 shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-slate-900">
            O&apos;quvchidan to&apos;lov qabul qilish ({month})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Summa (so'm) *"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
            />
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              min={0}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="Chegirma (so'm)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
            />
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
            >
              {Object.entries(METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowPaymentForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={saving || students.length === 0}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              To&apos;lovni saqlash
            </button>
          </div>
        </form>
      )}

      {/* Xarajat / Oylik formasi */}
      {showExpenseForm && canManage && (
        <form
          onSubmit={handleAddExpense}
          className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-slate-900">
            Yangi xarajat yoki O&apos;qituvchi oyligi
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
            >
              <option value="SALARY">O&apos;qituvchi oyligi</option>
              <option value="RENT">Ijara va kommunal</option>
              <option value="MARKETING">Marketing / Reklama</option>
              <option value="OTHER">Boshqa xarajat</option>
            </select>

            {expCategory === 'SALARY' && (
              <select
                value={expTeacherId}
                onChange={(e) => setExpTeacherId(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                <option value="">O&apos;qituvchini tanlang</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            )}

            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Izoh (masalan: Dekabr oyligi)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
            />
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1000}
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Summa (so'm) *"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowExpenseForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      )}

      {/* Tablar */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('payments')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            tab === 'payments'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          To&apos;lovlar ({payments.length})
        </button>
        <button
          onClick={() => setTab('debtors')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            tab === 'debtors'
              ? 'bg-amber-600 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Qarzdorlar ({summary.debtorsCount})
        </button>
        <button
          onClick={() => setTab('expenses')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            tab === 'expenses'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Xarajat va Oyliklar ({expenses.length})
        </button>
      </div>

      {/* Jadval kontenti */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : tab === 'payments' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th className="px-5 py-3 font-semibold">Summa</th>
                  <th className="px-5 py-3 font-semibold">Usul</th>
                  <th className="px-5 py-3 font-semibold">Oy</th>
                  <th className="px-5 py-3 font-semibold hidden md:table-cell">Sana</th>
                  {canManage && (
                    <th className="px-3 py-3 relative">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                      To&apos;lovlar mavjud emas.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">
                        <Link
                          href={`/dashboard/users/${p.student.id}`}
                          className="hover:text-blue-600 hover:underline"
                        >
                          {p.student.fullName}
                        </Link>
                      </td>
                      <td className="px-5 py-3 font-bold text-emerald-600 whitespace-nowrap">
                        +{p.amount.toLocaleString('ru-RU')} so&apos;m
                        {p.discount > 0 && (
                          <span className="block text-[11px] font-medium text-slate-400">
                            chegirma: {p.discount.toLocaleString('ru-RU')}
                          </span>
                        )}
                        {(p.refundedAmount ?? 0) > 0 && (
                          <span className="block text-[11px] font-semibold text-rose-600">
                            qaytarilgan: -{(p.refundedAmount ?? 0).toLocaleString('ru-RU')}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {METHOD_LABELS[p.method]}
                      </td>
                      <td className="px-5 py-3 text-slate-500">{p.forMonth}</td>
                      <td className="px-5 py-3 text-slate-500 hidden md:table-cell whitespace-nowrap">
                        {new Date(p.paidAt).toLocaleDateString('ru-RU')}
                      </td>
                      {canManage && (
                        <td className="px-3 py-1.5">
                          <RowActions
                            onEdit={() => setEditing({ type: 'payment', row: p })}
                            onDelete={() => setRemoving({ type: 'payment', row: p })}
                          />
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'debtors' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th className="px-5 py-3 font-semibold">Telefon</th>
                  <th className="px-5 py-3 font-semibold">Qarz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debtors.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-slate-400">
                      Qarzdorlar yo&apos;q!
                    </td>
                  </tr>
                ) : (
                  debtors.map((d) => (
                    <tr key={d.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">
                        <Link
                          href={`/dashboard/users/${d.id}`}
                          className="hover:text-blue-600 hover:underline"
                        >
                          {d.fullName}
                        </Link>
                      </td>
                      <td className="px-5 py-3 text-slate-600">{d.phone || '—'}</td>
                      <td className="px-5 py-3 font-bold text-rose-600 whitespace-nowrap">
                        {d.debt.toLocaleString('ru-RU')} so&apos;m
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="px-5 py-3 border-t border-slate-100 text-right">
              <Link href="/dashboard/debtors" className="text-sm font-semibold text-blue-600 hover:underline">
                Qarzdorlar sahifasi (izoh va holat bilan) →
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Sarlavha</th>
                  <th className="px-5 py-3 font-semibold">Kategoriya</th>
                  <th className="px-5 py-3 font-semibold">Summa</th>
                  <th className="px-5 py-3 font-semibold hidden md:table-cell">Sana</th>
                  {canManage && (
                    <th className="px-3 py-3 relative">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                      Xarajatlar mavjud emas.
                    </td>
                  </tr>
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">
                        {ex.title}
                        {ex.teacher ? ` (${ex.teacher.fullName})` : ''}
                      </td>
                      <td className="px-5 py-3 text-slate-600">{CATEGORY_LABELS[ex.category] ?? ex.category}</td>
                      <td className="px-5 py-3 font-bold text-rose-600 whitespace-nowrap">
                        -{ex.amount.toLocaleString('ru-RU')} so&apos;m
                      </td>
                      <td className="px-5 py-3 text-slate-500 hidden md:table-cell whitespace-nowrap">
                        {new Date(ex.spentAt).toLocaleDateString('ru-RU')}
                      </td>
                      {canManage && (
                        <td className="px-3 py-1.5">
                          <RowActions
                            onEdit={() => setEditing({ type: 'expense', row: ex })}
                            onDelete={() => setRemoving({ type: 'expense', row: ex })}
                          />
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FormModal
        open={!!editing}
        title={editing?.type === 'payment' ? "To'lovni tahrirlash" : 'Xarajatni tahrirlash'}
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={
          editing?.type === 'payment'
            ? {
                studentId: editing.row.student.id,
                amount: String(editing.row.amount),
                discount: String(editing.row.discount || 0),
                method: editing.row.method,
                forMonth: editing.row.forMonth,
                notes: editing.row.notes || '',
              }
            : editing?.type === 'expense'
              ? {
                  title: editing.row.title,
                  category: editing.row.category,
                  amount: String(editing.row.amount),
                  teacherId: editing.row.teacher?.id || teachers[0]?.id || '',
                }
              : {}
        }
        fields={
          editing?.type === 'payment'
            ? [
                {
                  name: 'studentId',
                  label: "O'quvchi",
                  type: 'select',
                  required: true,
                  full: true,
                  options: (students.some((s) => s.id === editing.row.student.id)
                    ? students
                    : [editing.row.student, ...students]
                  ).map((s) => ({ value: s.id, label: s.fullName })),
                },
                { name: 'amount', label: "Summa (so'm)", type: 'number', required: true, min: 1 },
                { name: 'discount', label: "Chegirma (so'm)", type: 'number', min: 0 },
                {
                  name: 'method',
                  label: "To'lov usuli",
                  type: 'select',
                  options: Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label })),
                },
                { name: 'forMonth', label: 'Qaysi oy uchun', type: 'month', required: true },
                { name: 'notes', label: 'Izoh', type: 'textarea' },
              ]
            : [
                { name: 'title', label: 'Xarajat nomi', required: true, full: true },
                {
                  name: 'category',
                  label: 'Turi',
                  type: 'select',
                  options: Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
                },
                { name: 'amount', label: "Summa (so'm)", type: 'number', required: true, min: 1 },
                {
                  name: 'teacherId',
                  label: "O'qituvchi",
                  type: 'select',
                  full: true,
                  showIf: (v) => v.category === 'SALARY',
                  options: teachers.map((t) => ({ value: t.id, label: t.fullName })),
                },
              ]
        }
      />

      <ConfirmDialog
        open={!!removing}
        title={removing?.type === 'payment' ? "To'lovni o'chirish" : "Xarajatni o'chirish"}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          removing?.type === 'payment' ? (
            <>
              <b className="text-slate-900">{removing.row.student.fullName}</b> uchun{' '}
              <b className="text-slate-900">{removing.row.amount.toLocaleString('ru-RU')} so&apos;m</b>{' '}
              to&apos;lov o&apos;chiriladi. Qarzdorlik qayta hisoblanadi.
            </>
          ) : removing?.type === 'expense' ? (
            <>
              <b className="text-slate-900">{removing.row.title}</b> (
              {removing.row.amount.toLocaleString('ru-RU')} so&apos;m) xarajati o&apos;chiriladi.
            </>
          ) : null
        }
      />
    </div>
  );
}
