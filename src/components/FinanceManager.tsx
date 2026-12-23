'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Loader2,
  Plus,
  Printer,
  Undo2,
  Wallet,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import { Badge } from '@/components/ui/Badge';
import { localMonthString } from '@/lib/dates';
import ExcelTools from '@/components/ExcelTools';
import RunChargesButton from '@/components/RunChargesButton';
import Link from 'next/link';
import { PageTitle } from '@/components/ui/PageHeader';
import { TableEmpty } from '@/components/ui/Table';
import Tabs, { tabId, tabPanelId } from '@/components/ui/Tabs';
import StatCard from '@/components/ui/StatCard';
import ReceiptsPanel from '@/components/ReceiptsPanel';
import FinanceReport from '@/components/FinanceReport';
import PaymentModal from '@/components/PaymentModal';
import {
  RefundPaymentModal,
  VoidPaymentModal,
  type PaymentActionTarget,
} from '@/components/PaymentActionModals';
import { METHOD_LABELS, creditsTuition, methodDisplay, purposeDisplay } from '@/lib/payment-methods';
import { printReceiptForPayment, printReceiptForRefund } from '@/lib/receipt-print';

interface RefundRow {
  id: string;
  amount: number;
  reason: string | null;
  createdAt: string;
}

interface PaymentRow {
  id: string;
  amount: number;
  discount: number;
  discountReason?: string | null;
  method: string;
  methodLabel?: string | null;
  purpose?: string | null;
  forMonth: string;
  paidAt: string;
  notes?: string | null;
  refundedAmount?: number;
  /** Bo'lingan to'lov (bir nechta usul) qatorlari bir xil batchId ga ega */
  batchId?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  group?: { id: string; name: string } | null;
  refunds?: RefundRow[];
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

const CATEGORY_LABELS: Record<string, string> = {
  SALARY: 'Ish haqi',
  RENT: 'Ijara',
  MARKETING: 'Marketing',
  OTHER: 'Boshqa',
};

const fmt = (n: number) => n.toLocaleString('ru-RU');

function actionTarget(p: PaymentRow): PaymentActionTarget {
  return {
    id: p.id,
    studentId: p.student.id,
    studentName: p.student.fullName,
    amount: p.amount,
    refundedAmount: p.refundedAmount ?? 0,
    method: p.method,
    methodLabel: p.methodLabel,
    purpose: p.purpose,
    split: !!p.batchId,
  };
}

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
  const [teachers, setTeachers] = useState<SimplePerson[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'payments' | 'debtors' | 'expenses' | 'receipts' | 'report'>('payments');
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refunding, setRefunding] = useState<PaymentActionTarget | null>(null);
  const [voiding, setVoiding] = useState<PaymentActionTarget | null>(null);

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
      setTeachers(data.teachers || []);
      if (data.teachers?.[0]?.id)
        setExpTeacherId((prev) => prev || data.teachers[0].id);
    }
    setLoading(false);
  }

  // To'lovlar o'chirilmaydi (bekor qilinadi yoki qaytariladi); faqat xarajat o'chiriladi
  const [removing, setRemoving] = useState<ExpenseRow | null>(null);

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(`/api/finance?type=expense&id=${removing.id}`, 'DELETE');
    if (!ok) return error;
    await loadFinance(month);
  }

  const [editing, setEditing] = useState<
    { type: 'payment'; row: PaymentRow } | { type: 'expense'; row: ExpenseRow } | null
  >(null);

  async function saveEdit(v: FormValues) {
    if (!editing) return;
    // To'lovda faqat izoh tahrirlanadi: summa/usul/o'quvchi o'zgarmaydi (xato bo'lsa — bekor qilib qayta kiritiladi)
    const body =
      editing.type === 'payment'
        ? {
            type: 'payment',
            id: editing.row.id,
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

  async function printFor(key: string, run: () => Promise<string | null>) {
    setPrintingId(key);
    setReceiptError(await run());
    setPrintingId(null);
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageTitle
          icon={<Wallet />}
          title="Moliya va Kassa"
          description={<>To&apos;lovlar, qarzdorlar, xarajatlar va o&apos;qituvchilar oyligi.</>}
        />

        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Oy"
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              loadFinance(e.target.value);
            }}
            className="px-3.5 py-2 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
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
                  setShowPaymentForm(true);
                  setShowExpenseForm(false);
                }}
                className="px-4 py-2 rounded-xl bg-success hover:bg-success-hover text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                To&apos;lov qabul qilish
              </button>
              <button
                onClick={() => {
                  setShowExpenseForm((v) => !v);
                  setShowPaymentForm(false);
                }}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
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
        <StatCard
          label="Jami kirim"
          value={<>{summary.totalIncome.toLocaleString('ru-RU')} so&apos;m</>}
          icon={<ArrowDownLeft />}
          tone="success"
          colorValue
        />
        <StatCard
          label="Jami chiqim"
          value={<>{summary.totalExpense.toLocaleString('ru-RU')} so&apos;m</>}
          icon={<ArrowUpRight />}
          tone="danger"
          colorValue
        />
        <StatCard
          label="Kirim − chiqim"
          value={<>{summary.netProfit.toLocaleString('ru-RU')} so&apos;m</>}
          tone="primary"
          hint={<>Kassa va foyda alohida: «Hisobot» bo&apos;limida</>}
        />
        <StatCard
          label="Qarzdorlar (hozir)"
          value={<>{summary.debtorsCount} ta</>}
          icon={<AlertCircle />}
          tone="warning"
          colorValue
          hint={summary.totalDebt > 0 ? <>jami {summary.totalDebt.toLocaleString('ru-RU')} so&apos;m</> : undefined}
        />
      </div>

      {/* Xarajat / Oylik formasi */}
      {showExpenseForm && canManage && (
        <form
          onSubmit={handleAddExpense}
          className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-fg">
            Yangi xarajat yoki O&apos;qituvchi oyligi
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <select aria-label="Xarajat turi"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              <option value="SALARY">O&apos;qituvchi oyligi</option>
              <option value="RENT">Ijara va kommunal</option>
              <option value="MARKETING">Marketing / Reklama</option>
              <option value="OTHER">Boshqa xarajat</option>
            </select>

            {expCategory === 'SALARY' && (
              <select aria-label="O'qituvchi"
                value={expTeacherId}
                onChange={(e) => setExpTeacherId(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="">O&apos;qituvchini tanlang</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            )}

            <input aria-label="Izoh"
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Izoh (masalan: Dekabr oyligi)"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <input aria-label="Summa (so'm)"
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1000}
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Summa (so'm) *"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowExpenseForm(false)}
              className="px-4 py-2 rounded-xl border border-border text-sm text-fg-2 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      )}

      {/* Tablar */}
      <Tabs
        label="Moliya bo'limlari"
        idPrefix="finance"
        controlsPanels
        value={tab}
        onChange={setTab}
        items={[
          { value: 'payments', label: "To'lovlar", count: payments.filter((p) => !p.voidedAt).length },
          { value: 'debtors', label: 'Qarzdorlar', count: summary.debtorsCount },
          { value: 'expenses', label: 'Xarajat va oyliklar', count: expenses.length },
          { value: 'receipts', label: 'Cheklar' },
          { value: 'report', label: 'Hisobot' },
        ]}
      />

      {receiptError && (
        <div role="alert" className="flex items-center gap-2 px-4 py-3 rounded-xl border border-danger-line bg-danger-soft text-sm text-danger-ink">
          <AlertCircle className="w-4 h-4" />
          {receiptError}
        </div>
      )}

      {/* Jadval kontenti */}
      <div
        role="tabpanel"
        id={tabPanelId('finance', tab)}
        aria-labelledby={tabId('finance', tab)}
        className="bg-surface rounded-2xl border border-border shadow-card overflow-hidden"
      >
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : tab === 'payments' ? (
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Summa</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Usul</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden lg:table-cell">Maqsad</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Oy</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Sana</th>
                  <th scope="col" className="px-3 py-3 relative">
                    <span className="sr-only">Chek</span>
                  </th>
                  {canManage && (
                    <th scope="col" className="px-3 py-3 relative">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {payments.length === 0 ? (
                  <TableEmpty colSpan={canManage ? 8 : 7} title={<>To&apos;lovlar mavjud emas.</>} />
                ) : (
                  payments.map((p) => {
                    const voided = !!p.voidedAt;
                    const refunded = p.refundedAmount ?? 0;
                    return (
                      <tr key={p.id} className={voided ? 'opacity-60' : ''}>
                        <td className="px-5 py-3 font-medium text-fg">
                          <Link
                            href={`/dashboard/students/${p.student.id}?tab=payments`}
                            className="hover:text-primary-ink hover:underline"
                          >
                            {p.student.fullName}
                          </Link>
                          {p.batchId && (
                            <span className="block mt-0.5">
                              <Badge tone="info">Bo&apos;lingan to&apos;lov</Badge>
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 font-bold whitespace-nowrap">
                          <span className={voided ? 'text-muted line-through' : 'text-success-ink'}>
                            +{fmt(p.amount)} so&apos;m
                          </span>
                          {voided && (
                            <span className="block mt-0.5">
                              <Badge tone="neutral">Bekor qilingan</Badge>
                            </span>
                          )}
                          {voided && p.voidReason && (
                            <span className="block text-[11px] font-medium text-muted max-w-[16rem] whitespace-normal">
                              {p.voidReason}
                            </span>
                          )}
                          {p.discount > 0 && (
                            <span className="block text-[11px] font-medium text-muted">
                              chegirma: {fmt(p.discount)}
                              {p.discountReason ? ` (${p.discountReason})` : ''}
                            </span>
                          )}
                          {!voided && refunded > 0 && (
                            <span className="block text-[11px] font-semibold text-danger-ink">
                              qaytarilgan: -{fmt(refunded)}
                            </span>
                          )}
                          {!voided &&
                            (p.refunds ?? []).map((r) => (
                              <span
                                key={r.id}
                                className="flex items-center gap-1 text-[11px] font-medium text-muted"
                              >
                                −{fmt(r.amount)} · {new Date(r.createdAt).toLocaleDateString('ru-RU')}
                                <button
                                  type="button"
                                  onClick={() => printFor(r.id, () => printReceiptForRefund(r.id))}
                                  disabled={printingId === r.id}
                                  aria-label={`${fmt(r.amount)} so'm qaytarish chekini chop etish`}
                                  title="Qaytarish chekini chiqarish"
                                  className="p-1 rounded text-muted hover:text-fg hover:bg-surface-2 cursor-pointer"
                                >
                                  {printingId === r.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Printer className="w-3 h-3" />
                                  )}
                                </button>
                              </span>
                            ))}
                        </td>
                        <td className="px-5 py-3 text-fg-2">{methodDisplay(p.method, p.methodLabel)}</td>
                        <td className="px-5 py-3 text-fg-2 hidden lg:table-cell">
                          {creditsTuition(p.purpose) ? (
                            <span className="text-muted">O&apos;qish</span>
                          ) : (
                            <Badge tone="warning">{purposeDisplay(p.purpose)}</Badge>
                          )}
                          {p.group && <span className="block text-[11px] text-muted">{p.group.name}</span>}
                        </td>
                        <td className="px-5 py-3 text-muted">{p.forMonth}</td>
                        <td className="px-5 py-3 text-muted hidden md:table-cell whitespace-nowrap">
                          {new Date(p.paidAt).toLocaleDateString('ru-RU')}
                        </td>
                        <td className="px-3 py-1.5">
                          <button
                            type="button"
                            onClick={() => printFor(p.id, () => printReceiptForPayment(p.id))}
                            disabled={printingId === p.id}
                            aria-label={`${p.student.fullName} to'lovi chekini chop etish`}
                            title="Chek chiqarish"
                            className="p-2 rounded-lg text-muted hover:text-fg hover:bg-surface-2 cursor-pointer"
                          >
                            {printingId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                          </button>
                        </td>
                        {canManage && (
                          <td className="px-3 py-1.5">
                            {!voided && (
                              <RowActions onEdit={() => setEditing({ type: 'payment', row: p })}>
                                {p.amount - refunded > 0 && (
                                  <IconButton
                                    label="To'lovni qaytarish"
                                    tone="danger"
                                    onClick={() => setRefunding(actionTarget(p))}
                                  >
                                    <Undo2 className="w-4 h-4" />
                                  </IconButton>
                                )}
                                {refunded === 0 && (
                                  <IconButton
                                    label="To'lovni bekor qilish"
                                    tone="danger"
                                    onClick={() => setVoiding(actionTarget(p))}
                                  >
                                    <Ban className="w-4 h-4" />
                                  </IconButton>
                                )}
                              </RowActions>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'receipts' ? (
          <ReceiptsPanel />
        ) : tab === 'report' ? (
          <FinanceReport month={month} methodLabels={METHOD_LABELS} categoryLabels={CATEGORY_LABELS} />
        ) : tab === 'debtors' ? (
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Telefon</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Qarz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {debtors.length === 0 ? (
                  <TableEmpty colSpan={3} title={<>Qarzdorlar yo&apos;q!</>} />
                ) : (
                  debtors.map((d) => (
                    <tr key={d.id}>
                      <td className="px-5 py-3 font-medium text-fg">
                        <Link
                          href={`/dashboard/students/${d.id}?tab=payments`}
                          className="hover:text-primary-ink hover:underline"
                        >
                          {d.fullName}
                        </Link>
                      </td>
                      <td className="px-5 py-3 text-fg-2">{d.phone || '—'}</td>
                      <td className="px-5 py-3 font-bold text-danger-ink whitespace-nowrap">
                        {d.debt.toLocaleString('ru-RU')} so&apos;m
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="px-5 py-3 border-t border-border-subtle text-right">
              <Link href="/dashboard/debtors" className="text-sm font-semibold text-primary-ink hover:underline">
                Qarzdorlar sahifasi (izoh va holat bilan) →
              </Link>
            </div>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">Sarlavha</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Kategoriya</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Summa</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Sana</th>
                  {canManage && (
                    <th scope="col" className="px-3 py-3 relative">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {expenses.length === 0 ? (
                  <TableEmpty colSpan={5} title={<>Xarajatlar mavjud emas.</>} />
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-5 py-3 font-medium text-fg">
                        {ex.title}
                        {ex.teacher ? ` (${ex.teacher.fullName})` : ''}
                      </td>
                      <td className="px-5 py-3 text-fg-2">{CATEGORY_LABELS[ex.category] ?? ex.category}</td>
                      <td className="px-5 py-3 font-bold text-danger-ink whitespace-nowrap">
                        -{ex.amount.toLocaleString('ru-RU')} so&apos;m
                      </td>
                      <td className="px-5 py-3 text-muted hidden md:table-cell whitespace-nowrap">
                        {new Date(ex.spentAt).toLocaleDateString('ru-RU')}
                      </td>
                      {canManage && (
                        <td className="px-3 py-1.5">
                          <RowActions
                            onEdit={() => setEditing({ type: 'expense', row: ex })}
                            onDelete={() => setRemoving(ex)}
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

      <PaymentModal
        open={showPaymentForm && canManage}
        onClose={() => setShowPaymentForm(false)}
        month={month}
        onSaved={() => loadFinance(month)}
        onReceiptError={setReceiptError}
      />

      <RefundPaymentModal
        payment={refunding}
        onClose={() => setRefunding(null)}
        onDone={() => loadFinance(month)}
        onReceiptError={setReceiptError}
      />

      <VoidPaymentModal payment={voiding} onClose={() => setVoiding(null)} onDone={() => loadFinance(month)} />

      <FormModal
        open={!!editing}
        title={editing?.type === 'payment' ? "To'lov izohini tahrirlash" : 'Xarajatni tahrirlash'}
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={
          editing?.type === 'payment'
            ? { notes: editing.row.notes || '' }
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
                  name: 'notes',
                  label: 'Izoh',
                  type: 'textarea',
                  full: true,
                  hint: "Summa, usul va o'quvchi o'zgartirilmaydi. Xato kiritilgan bo'lsa, to'lovni bekor qilib, qaytadan kiriting.",
                },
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
        title="Xarajatni o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          removing ? (
            <>
              <b className="text-fg">{removing.title}</b> ({removing.amount.toLocaleString('ru-RU')} so&apos;m)
              xarajati o&apos;chiriladi.
            </>
          ) : null
        }
      />
    </div>
  );
}
