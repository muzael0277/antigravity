'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Ban, History, Loader2, MinusCircle, Phone, Play, Plus, Printer, Snowflake, Tag, Undo2, Wallet } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import PriceConfirmDialog, { type PriceConfirm } from '@/components/PriceConfirmDialog';
import { IconButton } from '@/components/ui/RowActions';
import {
  CHARGE_KIND_LABELS,
  CHARGE_SOURCE_LABELS,
  PRICING_LABELS,
  REFUND_REASON_LABELS,
  type PricingType,
} from '@/lib/billing';
import { localDateString, localMonthString } from '@/lib/dates';
import { digitsOnly } from '@/lib/money-input';
import { personalPriceHints, priceSourceLabel } from '@/lib/pricing-rules';
import { TableEmpty } from '@/components/ui/Table';
import { Badge, StatusPill } from '@/components/ui/Badge';
import PaymentModal, { type PaymentStudent } from '@/components/PaymentModal';
import {
  RefundPaymentModal,
  VoidPaymentModal,
  type PaymentActionTarget,
} from '@/components/PaymentActionModals';
import { creditsTuition, methodDisplay, purposeDisplay } from '@/lib/payment-methods';
import { printReceiptForPayment, printReceiptForRefund } from '@/lib/receipt-print';

interface Ledger {
  student: { id: string; fullName: string; phone: string | null; email: string | null; isActive: boolean; studentCode?: string | null };
  balance: { paid: number; charged: number; refunded: number; balance: number };
  billingStartedAt: string;
  payments: {
    id: string;
    amount: number;
    discount: number;
    discountReason: string | null;
    method: string;
    methodLabel: string | null;
    purpose: string;
    forMonth: string;
    paidAt: string;
    notes: string | null;
    refundedAmount: number;
    refundedAt: string | null;
    refundNote: string | null;
    countsToBalance: boolean;
    /** Bo'lingan to'lov (bir nechta usul) qatorlari bir xil batchId ga ega */
    batchId: string | null;
    voidedAt: string | null;
    voidReason: string | null;
    group: { id: string; name: string } | null;
    refunds: { id: string; amount: number; reason: string | null; createdAt: string }[];
  }[];
  charges: {
    id: string;
    kind: string;
    source: string;
    period: string | null;
    periodStart: string | null;
    periodEnd: string | null;
    endDate: string | null;
    amount: number;
    refunded: number;
    status: string;
    comment: string | null;
    createdAt: string;
    group: { id: string; name: string } | null;
    refunds: { id: string; amount: number; reason: string; lessonsCount: number | null; createdAt: string }[];
  }[];
  enrollments: {
    id: string;
    joinedAt: string;
    group: { id: string; name: string; isActive: boolean; daysOfWeek: string; teacher: string; courseName: string };
    pricing: {
      pricingType: PricingType;
      basePrice: number;
      unitPrice: number;
      packageLessons: number | null;
      source: 'PERSONAL' | 'GROUP' | 'COURSE';
    };
  }[];
  freezes: {
    id: string;
    fromDate: string;
    toDate: string;
    reason: string | null;
    cancelledAt: string | null;
    group: { name: string };
  }[];
  prices: {
    id: string;
    price: number | null;
    discountPercent: number | null;
    discountAmount: number | null;
    validFrom: string;
    validTo: string | null;
    note: string | null;
    group: { name: string };
  }[];
}

const fmt = (n: number) => n.toLocaleString('ru-RU');
const date = (s: string) => new Date(s).toLocaleDateString('ru-RU');

function periodLabel(c: Ledger['charges'][number]) {
  if (c.kind === 'MONTHLY' && c.periodStart && c.periodEnd) {
    return c.periodStart.endsWith('-01') ? c.period : `${c.periodStart} — ${c.periodEnd}`;
  }
  if (c.kind === 'PERIOD' && c.periodStart && c.periodEnd) return `${c.periodStart} — ${c.periodEnd}`;
  if (c.kind === 'PACKAGE') return c.period?.replace('PKG-', '') + '-paket';
  if (c.kind === 'OPENING') return c.period ? `${c.period.split('-').reverse().join('.')} gacha` : 'Eski qarz';
  return c.period || '—';
}

function priceLabel(p: Ledger['prices'][number]) {
  if (p.price !== null) return `Narx: ${fmt(p.price)} so'm`;
  if (p.discountPercent) return `Chegirma: ${p.discountPercent}%`;
  if (p.discountAmount) return `Chegirma: ${fmt(p.discountAmount)} so'm`;
  return '—';
}

type Dialog =
  | { type: 'manual' }
  | { type: 'opening' }
  | { type: 'freeze' }
  | { type: 'price' }
  | null;

/**
 * Tashqaridan (o'quvchi profilining yuqoridagi amallar paneli) shu bo'limdagi oynani ochish buyrug'i.
 * `n` har safar oshadi: bir xil buyruq qayta berilsa ham oyna qayta ochiladi.
 */
export interface BillingCommand {
  type: 'pay' | 'freeze' | 'price' | 'resume';
  n: number;
}

export default function StudentProfile({
  studentId,
  canManage,
  canEnterOpening = false,
  embedded = false,
  view = 'payments',
  command = null,
  onChanged,
}: {
  studentId: string;
  canManage: boolean;
  canEnterOpening?: boolean;
  /** Yangi o'quvchi profilining ichida: o'z sarlavhasi chizilmaydi, faqat `view` bo'limi ko'rsatiladi */
  embedded?: boolean;
  /** `payments`: balans, to'lovlar va hisoblar. `discounts`: guruh narxlari, muzlatish, shaxsiy narx va chegirma */
  view?: 'payments' | 'discounts';
  command?: BillingCommand | null;
  /** Har bir muvaffaqiyatli o'zgarishdan keyin (profil sarlavhasidagi balansni yangilash uchun) */
  onChanged?: () => void;
}) {
  const [data, setData] = useState<Ledger | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [cancelling, setCancelling] = useState<Ledger['charges'][number] | null>(null);
  const [unfreezing, setUnfreezing] = useState<Ledger['freezes'][number] | null>(null);
  const [resuming, setResuming] = useState<Ledger['freezes'][number] | null>(null);
  const [resumePick, setResumePick] = useState(false);
  const [seenCommand, setSeenCommand] = useState(0);
  const [removingPrice, setRemovingPrice] = useState<Ledger['prices'][number] | null>(null);
  const [priceConfirm, setPriceConfirm] = useState<PriceConfirm | null>(null);
  const [paying, setPaying] = useState(false);
  const [refunding, setRefunding] = useState<PaymentActionTarget | null>(null);
  const [voiding, setVoiding] = useState<PaymentActionTarget | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  const url =`/api/students/${encodeURIComponent(studentId)}/billing`;

  function apply({ ok, data: d }: { ok: boolean; data: Ledger }) {
    if (ok) setData(d);
    else setNotFound(true);
    setLoading(false);
  }

  async function reload() {
    apply(await fetchJson<Ledger>(url));
    onChanged?.();
  }

  // Tashqi buyruq (profil sarlavhasidagi tugmalar): React tavsiya etgan "render paytida holatni moslash" usuli
  if (command && command.n !== seenCommand) {
    setSeenCommand(command.n);
    if (command.type === 'pay') setPaying(true);
    else if (command.type === 'resume') setResumePick(true);
    else setDialog({ type: command.type });
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<Ledger>(url).then((r) => {
      if (!ignore) apply(r);
    });
    return () => {
      ignore = true;
    };
  }, [url]);

  async function act(body: Record<string, unknown>): Promise<string | void> {
    const { ok, data: res, error } = await sendJson<{ needsConfirm?: boolean }>(url, 'POST', body);
    if (!ok) {
      // Shubhali shaxsiy narx yoki chegirma: server to'xtatdi, aniq tasdiqlansa bayroq bilan qayta yuboriladi
      if (res.needsConfirm) {
        setPriceConfirm({ message: error, retry: () => act({ ...body, confirmPriceWarning: true }) });
        return;
      }
      return error;
    }
    setDialog(null);
    await reload();
  }

  async function printFor(key: string, run: () => Promise<string | null>) {
    setPrintingId(key);
    setReceiptError(await run());
    setPrintingId(null);
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-2xl skeleton-shimmer" />
        <div className="h-48 rounded-2xl skeleton-shimmer" />
      </div>
    );
  }
  if (notFound || !data) {
    return (
      <div className="bg-surface p-10 rounded-2xl border border-border text-center text-sm text-muted">
        O&apos;quvchi topilmadi.{' '}
        <Link href="/dashboard/students" className="text-primary-ink hover:underline">
          Ro&apos;yxatga qaytish
        </Link>
      </div>
    );
  }

  const { student, balance } = data;
  const negative = balance.balance < 0;
  /** To'lov oynasi shu o'quvchi bilan oldindan to'ldiriladi (qidiruv kerak emas) */
  const paymentStudent: PaymentStudent = {
    id: student.id,
    fullName: student.fullName,
    phone: student.phone,
    studentCode: student.studentCode ?? null,
    isActive: student.isActive,
    balance: balance.balance,
    groups: data.enrollments.map((e) => ({ id: e.group.id, name: e.group.name })),
  };
  const groupOptions = data.enrollments.map((e) => ({ value: e.group.id, label: e.group.name }));
  const today = localDateString();
  /** Shaxsiy narx formasi: tanlangan guruhning chegirmasiz narxiga qarab izoh va ogohlantirish */
  const personalHints = (v: FormValues) =>
    personalPriceHints({
      mode: v.mode,
      value: v.value,
      base: data.enrollments.find((e) => e.group.id === v.groupId)?.pricing.basePrice,
    });

  /** Hali tugamagan muzlatishlar: "davom ettirish" faqat shularga */
  const activeFreezes = data.freezes.filter((f) => !f.cancelledAt && f.toDate >= today);

  async function resumeFreezeOn(freezeId: string, date: string): Promise<string | void> {
    const { ok, error } = await sendJson(url, 'POST', { action: 'resumeFreeze', freezeId, date });
    if (!ok) return error;
    await reload();
  }

  const showPayments = !embedded || view === 'payments';
  const showDiscounts = !embedded || view === 'discounts';

  const actionButtons = canManage && (
    <div className="flex flex-wrap gap-2">
      {showPayments && (
        <button
          type="button"
          onClick={() => setPaying(true)}
          className="px-4 py-2 rounded-xl bg-success hover:bg-success-hover text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          To&apos;lov qabul qilish
        </button>
      )}
      {showPayments && canEnterOpening && (
        <button
          type="button"
          onClick={() => setDialog({ type: 'opening' })}
          className="px-4 py-2 rounded-xl border border-danger-line bg-danger-soft text-danger-ink text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <History className="w-4 h-4" />
          Eski qarz qo&apos;shish
        </button>
      )}
      {showPayments && (
        <button
          type="button"
          onClick={() => setDialog({ type: 'manual' })}
          className="px-4 py-2 rounded-xl bg-danger hover:bg-danger-hover text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <MinusCircle className="w-4 h-4" />
          Balansdan yechish
        </button>
      )}
      {showDiscounts && (
        <button
          type="button"
          disabled={groupOptions.length === 0}
          onClick={() => setDialog({ type: 'freeze' })}
          className="px-4 py-2 rounded-xl border border-info-line bg-info-soft hover:bg-info-soft disabled:opacity-50 text-info-ink text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Snowflake className="w-4 h-4" />
          Muzlatish
        </button>
      )}
      {showDiscounts && (
        <button
          type="button"
          disabled={groupOptions.length === 0}
          onClick={() => setDialog({ type: 'price' })}
          className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-2 disabled:opacity-50 text-fg-2 text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Tag className="w-4 h-4" />
          Shaxsiy narx / chegirma
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in-up">
      {embedded ? (
        actionButtons
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <Link
              href="/dashboard/students"
              className="text-xs font-medium text-muted hover:text-fg inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
              O&apos;quvchilar
            </Link>
            <h1 className="text-xl sm:text-2xl font-bold text-fg mt-1 flex flex-wrap items-center gap-2">
              {student.fullName}
              {negative ? (
                <StatusPill tone="danger">Qarzdor</StatusPill>
              ) : (
                <StatusPill tone="success">Qarzi yo&apos;q</StatusPill>
              )}
            </h1>
            <p className="text-sm text-muted mt-0.5 flex items-center gap-1.5">
              {student.studentCode && (
                <span className="mr-2 inline-flex px-1.5 py-0.5 rounded bg-surface-2 text-xs font-mono font-semibold text-fg-2">
                  ID: {student.studentCode}
                </span>
              )}
              <Phone className="w-3.5 h-3.5" />
              {student.phone || '—'}
              {!student.isActive && <span className="ml-2 text-xs text-muted">(faol emas)</span>}
            </p>
          </div>
          {actionButtons}
        </div>
      )}

      {showPayments && (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div
          className={`p-5 rounded-2xl border shadow-sm ${
            negative ? 'bg-danger-soft border-danger-line' : 'bg-surface border-border'
          }`}
        >
          <p className="text-xs font-medium text-muted flex items-center gap-1">
            <Wallet className="w-4 h-4" />
            Balans
          </p>
          <p className={`text-2xl font-bold mt-2 ${negative ? 'text-danger-ink' : 'text-success-ink'}`}>
            {fmt(balance.balance)} so&apos;m
          </p>
          {negative && <p className="text-sm font-semibold text-danger-ink mt-1">Qarzi bor</p>}
        </div>
        <div className="bg-surface p-5 rounded-2xl border border-border shadow-sm">
          <p className="text-xs font-medium text-muted">To&apos;langan (balansga kirgan)</p>
          <p className="text-xl font-bold text-success-ink mt-2">{fmt(balance.paid)} so&apos;m</p>
        </div>
        <div className="bg-surface p-5 rounded-2xl border border-border shadow-sm">
          <p className="text-xs font-medium text-muted">Hisoblangan (qaytarilgandan keyin)</p>
          <p className="text-xl font-bold text-fg mt-2">
            {fmt(balance.charged - balance.refunded)} so&apos;m
          </p>
          {balance.refunded > 0 && (
            <p className="text-xs text-muted mt-1">qaytarilgan: {fmt(balance.refunded)} so&apos;m</p>
          )}
        </div>
      </div>
      )}

      {/* Guruhlar va narxlar */}
      {showDiscounts && (
      <section className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <h2 className="px-5 py-3.5 border-b border-border-subtle font-bold text-fg text-sm">Guruhlar</h2>
        {data.enrollments.length === 0 ? (
          <p className="p-5 text-sm text-muted">Guruhga biriktirilmagan.</p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {data.enrollments.map((e) => (
              <div key={e.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-semibold text-fg">
                    {e.group.name}
                    {!e.group.isActive && <span className="ml-1.5 text-xs text-muted">(arxiv)</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {e.group.courseName} • {e.group.teacher} • {e.group.daysOfWeek} • qo&apos;shilgan: {e.joinedAt}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-fg">
                    {fmt(e.pricing.unitPrice)} so&apos;m
                    {e.pricing.unitPrice !== e.pricing.basePrice && (
                      <span className="ml-1.5 text-xs text-muted line-through">{fmt(e.pricing.basePrice)}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted">
                    {PRICING_LABELS[e.pricing.pricingType]}
                    {e.pricing.packageLessons ? ` (${e.pricing.packageLessons} dars)` : ''} •{' '}
                    {priceSourceLabel(e.pricing.source)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {showPayments && (
        <>
      {/* To'lovlar */}
      <section className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <h2 className="px-5 py-3.5 border-b border-border-subtle font-bold text-fg text-sm">
          To&apos;lovlar va hisoblar
        </h2>
        {receiptError && (
          <div
            role="alert"
            className="m-4 flex items-center gap-2 px-4 py-3 rounded-xl border border-danger-line bg-danger-soft text-sm text-danger-ink"
          >
            {receiptError}
          </div>
        )}
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">Sana</th>
                <th scope="col" className="px-5 py-3 font-semibold">Summa</th>
                <th scope="col" className="px-5 py-3 font-semibold">Usul</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden sm:table-cell">Oy</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Izoh</th>
                <th scope="col" className="px-3 py-3">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.payments.length === 0 ? (
                <TableEmpty colSpan={6} title={<>To&apos;lovlar yo&apos;q.</>} />
              ) : (
                data.payments.map((p) => {
                  const voided = !!p.voidedAt;
                  const tuition = creditsTuition(p.purpose);
                  const target: PaymentActionTarget = {
                    id: p.id,
                    studentId: student.id,
                    studentName: student.fullName,
                    amount: p.amount,
                    refundedAmount: p.refundedAmount,
                    method: p.method,
                    methodLabel: p.methodLabel,
                    purpose: p.purpose,
                    split: !!p.batchId,
                  };
                  return (
                    <tr key={p.id} className={voided || (tuition && !p.countsToBalance) ? 'opacity-60' : ''}>
                      <td className="px-5 py-3 text-fg-2 whitespace-nowrap">{date(p.paidAt)}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={voided ? 'font-bold text-muted line-through' : 'font-bold text-success-ink'}>
                          +{fmt(p.amount)} so&apos;m
                        </span>
                        {p.batchId && (
                          <span className="block mt-0.5">
                            <Badge tone="info">Bo&apos;lingan to&apos;lov</Badge>
                          </span>
                        )}
                        {voided && (
                          <span className="block mt-0.5">
                            <Badge tone="neutral">Bekor qilingan</Badge>
                          </span>
                        )}
                        {voided && p.voidReason && (
                          <span className="block text-[11px] text-muted max-w-[16rem] whitespace-normal">
                            {p.voidReason}
                          </span>
                        )}
                        {p.discount > 0 && (
                          <span className="block text-[11px] text-muted">
                            chegirma: {fmt(p.discount)}
                            {p.discountReason ? ` (${p.discountReason})` : ''}
                          </span>
                        )}
                        {!voided && p.refundedAmount > 0 && (
                          <span className="block text-[11px] font-semibold text-danger-ink">
                            qaytarilgan: -{fmt(p.refundedAmount)}
                          </span>
                        )}
                        {!voided &&
                          p.refunds.map((r) => (
                            <span key={r.id} className="flex items-center gap-1 text-[11px] text-muted">
                              −{fmt(r.amount)} · {date(r.createdAt)}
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
                        {!voided && tuition && !p.countsToBalance && (
                          <span className="block text-[11px] text-muted">
                            hisoblash boshlanishidan oldingi to&apos;lov (balansga kirmaydi)
                          </span>
                        )}
                        {!voided && !tuition && (
                          <span className="block text-[11px] text-muted">o&apos;qish balansiga kirmaydi</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-fg-2">
                        {methodDisplay(p.method, p.methodLabel)}
                        {!tuition && (
                          <span className="block mt-0.5">
                            <Badge tone="warning">{purposeDisplay(p.purpose)}</Badge>
                          </span>
                        )}
                        {p.group && <span className="block text-[11px] text-muted">{p.group.name}</span>}
                      </td>
                      <td className="px-5 py-3 text-muted hidden sm:table-cell">{p.forMonth}</td>
                      <td className="px-5 py-3 text-muted text-xs hidden md:table-cell">
                        {[p.notes, p.refundNote].filter(Boolean).join(' • ') || '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => printFor(p.id, () => printReceiptForPayment(p.id))}
                          disabled={printingId === p.id}
                          aria-label="Chek chiqarish"
                          title="Chek chiqarish"
                          className="p-2 rounded-lg text-muted hover:text-fg hover:bg-surface-2 cursor-pointer"
                        >
                          {printingId === p.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Printer className="w-4 h-4" />
                          )}
                        </button>
                        {canManage && !voided && p.amount - p.refundedAmount > 0 && (
                          <IconButton label="To'lovni qaytarish" tone="danger" onClick={() => setRefunding(target)}>
                            <Undo2 className="w-4 h-4" />
                          </IconButton>
                        )}
                        {canManage && !voided && p.refundedAmount === 0 && (
                          <IconButton label="To'lovni bekor qilish" tone="danger" onClick={() => setVoiding(target)}>
                            <Ban className="w-4 h-4" />
                          </IconButton>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Hisoblangan qarzdorliklar */}
      <section className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <h2 className="px-5 py-3.5 border-b border-border-subtle font-bold text-fg text-sm">
          Hisoblangan qarzdorliklar
        </h2>
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">Davr</th>
                <th scope="col" className="px-5 py-3 font-semibold">Summa</th>
                <th scope="col" className="px-5 py-3 font-semibold">Qaytarilgan</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Manba</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden lg:table-cell">Izoh</th>
                {canManage && (
                  <th scope="col" className="px-3 py-3">
                    <span className="sr-only">Amallar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.charges.length === 0 ? (
                <TableEmpty colSpan={6} title={<>Hisoblar yo&apos;q.</>} />
              ) : (
                data.charges.map((c) => {
                  const cancelled = c.status !== 'ACTIVE';
                  return (
                    <tr key={c.id} className={cancelled ? 'opacity-50' : ''}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-fg whitespace-nowrap">{periodLabel(c)}</p>
                        <p className="text-xs text-muted">
                          {CHARGE_KIND_LABELS[c.kind] ?? c.kind}
                          {c.group ? ` • ${c.group.name}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={`font-bold ${cancelled ? 'line-through text-muted' : 'text-danger-ink'}`}>
                          -{fmt(c.amount)} so&apos;m
                        </span>
                        {cancelled && <span className="block text-[11px] text-muted">bekor qilingan</span>}
                      </td>
                      <td className="px-5 py-3 text-xs whitespace-nowrap">
                        {c.refunded !== 0 ? (
                          <span className="font-semibold text-success-ink">+{fmt(c.refunded)} so&apos;m</span>
                        ) : (
                          '—'
                        )}
                        {c.refunds.map((r) => (
                          <span key={r.id} className="block text-[11px] text-muted">
                            {REFUND_REASON_LABELS[r.reason] ?? r.reason}: {r.amount > 0 ? '+' : ''}
                            {fmt(r.amount)}
                          </span>
                        ))}
                      </td>
                      <td className="px-5 py-3 text-xs text-muted hidden md:table-cell">
                        {CHARGE_SOURCE_LABELS[c.source] ?? c.source}
                        <span className="block text-muted">{date(c.createdAt)}</span>
                      </td>
                      <td className="px-5 py-3 text-xs text-muted hidden lg:table-cell max-w-xs">
                        {c.comment || '—'}
                        {c.endDate && <span className="block text-muted">chiqish: {c.endDate}</span>}
                      </td>
                      {canManage && (
                        <td className="px-3 py-1.5 text-right">
                          {!cancelled && (
                            <IconButton label="Hisobni bekor qilish" tone="danger" onClick={() => setCancelling(c)}>
                              <Ban className="w-4 h-4" />
                            </IconButton>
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
      </section>
        </>
      )}

      {showDiscounts && (embedded || data.freezes.length > 0 || data.prices.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
            <h2 className="px-5 py-3.5 border-b border-border-subtle font-bold text-fg text-sm">Muzlatishlar</h2>
            {data.freezes.length === 0 ? (
              <p className="p-5 text-sm text-muted">Yo&apos;q.</p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {data.freezes.map((f) => (
                  <div
                    key={f.id}
                    className={`px-5 py-3 flex items-center justify-between gap-2 text-sm ${f.cancelledAt ? 'opacity-50' : ''}`}
                  >
                    <div>
                      <p className="font-medium text-fg">
                        {f.group.name}: {f.fromDate} — {f.toDate}
                      </p>
                      <p className="text-xs text-muted">
                        {f.reason || '—'}
                        {f.cancelledAt ? ' • bekor qilingan' : ''}
                      </p>
                    </div>
                    {canManage && !f.cancelledAt && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        {f.toDate >= today && (
                          <IconButton label="Muzlatishni tugatish (davom ettirish)" tone="success" onClick={() => setResuming(f)}>
                            <Play className="w-4 h-4" />
                          </IconButton>
                        )}
                        <IconButton label="Muzlatishni bekor qilish" tone="danger" onClick={() => setUnfreezing(f)}>
                          <Ban className="w-4 h-4" />
                        </IconButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
            <h2 className="px-5 py-3.5 border-b border-border-subtle font-bold text-fg text-sm">
              Shaxsiy narx va chegirmalar
            </h2>
            {data.prices.length === 0 ? (
              <p className="p-5 text-sm text-muted">Yo&apos;q.</p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {data.prices.map((p) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium text-fg">
                        {p.group.name}: {priceLabel(p)}
                      </p>
                      <p className="text-xs text-muted">
                        {p.validFrom} — {p.validTo || 'muddatsiz'}
                        {p.note ? ` • ${p.note}` : ''}
                      </p>
                    </div>
                    {canManage && (
                      <IconButton label="O'chirish" tone="danger" onClick={() => setRemovingPrice(p)}>
                        <Ban className="w-4 h-4" />
                      </IconButton>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <FormModal
        open={dialog?.type === 'manual'}
        title="Balansdan yechish"
        submitLabel="Yechish"
        onClose={() => setDialog(null)}
        onSubmit={(v: FormValues) =>
          act({ action: 'manualCharge', amount: v.amount, comment: v.comment, groupId: v.groupId || null })
        }
        initial={{ amount: '', comment: '', groupId: '' }}
        fields={[
          { name: 'amount', label: "Summa (so'm)", type: 'number', required: true, min: 1 },
          {
            name: 'groupId',
            label: 'Guruh (ixtiyoriy)',
            type: 'select',
            options: [{ value: '', label: '— Guruhsiz —' }, ...groupOptions],
          },
          {
            name: 'comment',
            label: 'Izoh',
            type: 'textarea',
            required: true,
            placeholder: "Masalan: kitob uchun",
          },
        ]}
      />

      <FormModal
        open={dialog?.type === 'opening'}
        title="Eski qarz qo'shish"
        submitLabel="Qo'shish"
        onClose={() => setDialog(null)}
        onSubmit={(v: FormValues) => act({ action: 'openingDebt', amount: v.amount, date: v.date, note: v.note })}
        initial={{ amount: '', date: today, note: '' }}
        fields={[
          {
            name: 'amount',
            label: "Qarz summasi (so'm)",
            type: 'number',
            required: true,
            min: 1,
            hint: "EXXO CRM'ga o'tishdan oldingi qarz. To'lovlar uni oddiy qarz kabi yopadi.",
          },
          { name: 'date', label: 'Qarz sanasi', type: 'date', hint: "Bilmasangiz, bugungi sana qoladi" },
          { name: 'note', label: 'Izoh (ixtiyoriy)', type: 'textarea', placeholder: 'Masalan: sentyabr-oktyabr oylari uchun' },
        ]}
      />

      <FormModal
        open={dialog?.type === 'freeze'}
        title="Guruhda muzlatish"
        submitLabel="Muzlatish"
        onClose={() => setDialog(null)}
        onSubmit={(v: FormValues) =>
          act({ action: 'freeze', groupId: v.groupId, fromDate: v.fromDate, toDate: v.toDate, reason: v.reason })
        }
        initial={{ groupId: groupOptions[0]?.value || '', fromDate: today, toDate: today, reason: '' }}
        fields={[
          { name: 'groupId', label: 'Guruh', type: 'select', required: true, full: true, options: groupOptions },
          { name: 'fromDate', label: 'Boshlanish', type: 'date', required: true },
          { name: 'toDate', label: 'Tugash', type: 'date', required: true },
          {
            name: 'reason',
            label: 'Sabab',
            type: 'textarea',
            placeholder: 'Masalan: kasallik',
          },
        ]}
      />

      <FormModal
        open={dialog?.type === 'price'}
        title="Shaxsiy narx yoki chegirma"
        onClose={() => setDialog(null)}
        onSubmit={(v: FormValues) =>
          act({
            action: 'setPrice',
            groupId: v.groupId,
            mode: v.mode,
            // So'mda maydon faqat raqam ko'rsatadi: aynan ekrandagi qiymat yuboriladi
            value: v.mode === 'PERCENT' ? v.value : digitsOnly(v.value),
            validFrom: v.validFrom,
            validTo: v.validTo || null,
            note: v.note,
          })
        }
        initial={{ groupId: groupOptions[0]?.value || '', mode: 'PERCENT', value: '', validFrom: today, validTo: '', note: '' }}
        fields={[
          { name: 'groupId', label: 'Guruh', type: 'select', required: true, full: true, options: groupOptions },
          {
            name: 'mode',
            label: 'Turi',
            type: 'select',
            options: [
              { value: 'PERCENT', label: 'Chegirma (%)' },
              { value: 'AMOUNT', label: "Chegirma (so'm)" },
              { value: 'PRICE', label: "Qat'iy shaxsiy narx (so'm)" },
            ],
          },
          {
            name: 'value',
            label: 'Qiymat',
            type: 'number',
            required: true,
            min: 0,
            // Foizda oddiy son, narx va summa chegirmasida ming ajratgichli pul maydoni
            moneyIf: (v) => v.mode !== 'PERCENT',
            help: (v) => personalHints(v).help,
            warn: (v) => personalHints(v).warn,
          },
          { name: 'validFrom', label: 'Boshlanish', type: 'date', required: true },
          { name: 'validTo', label: 'Tugash (ixtiyoriy)', type: 'date' },
          {
            name: 'note',
            label: 'Izoh',
            type: 'textarea',
            hint: "Faqat bundan keyingi hisoblarga ta'sir qiladi, oldingi hisoblar o'zgarmaydi.",
          },
        ]}
      />

      <PriceConfirmDialog confirm={priceConfirm} onClose={() => setPriceConfirm(null)} />

      <FormModal
        open={resumePick}
        title="Muzlatishni davom ettirish"
        submitLabel="Davom ettirish"
        onClose={() => setResumePick(false)}
        onSubmit={async (v: FormValues) => {
          const picked = data.freezes.find((f) => f.id === v.freezeId);
          if (!picked) return 'Muzlatishni tanlang';
          const error = await resumeFreezeOn(picked.id, v.date);
          if (error) return error;
          setResumePick(false);
        }}
        initial={{ freezeId: activeFreezes[0]?.id || '', date: today }}
        fields={[
          {
            name: 'freezeId',
            label: 'Muzlatish',
            type: 'select',
            required: true,
            full: true,
            options: activeFreezes.length
              ? activeFreezes.map((f) => ({ value: f.id, label: `${f.group.name}: ${f.fromDate} — ${f.toDate}` }))
              : [{ value: '', label: "Faol muzlatish yo'q" }],
          },
          {
            name: 'date',
            label: 'Davom ettirish sanasi',
            type: 'date',
            required: true,
            hint: "O'tgan muzlatilgan kunlar muzlatilgan bo'lib qoladi, shu sanadan boshlab darslar yana hisoblanadi.",
          },
        ]}
      />

      <FormModal
        open={!!resuming}
        title="Muzlatishni davom ettirish"
        submitLabel="Davom ettirish"
        onClose={() => setResuming(null)}
        onSubmit={async (v: FormValues) => {
          if (!resuming) return;
          const error = await resumeFreezeOn(resuming.id, v.date);
          if (error) return error;
          setResuming(null);
        }}
        initial={{ date: today }}
        fields={[
          {
            name: 'date',
            label: `${resuming?.group.name ?? ''}: ${resuming?.fromDate ?? ''} — ${resuming?.toDate ?? ''}`,
            type: 'date',
            required: true,
            full: true,
            hint: "O'tgan muzlatilgan kunlar muzlatilgan bo'lib qoladi, shu sanadan boshlab darslar yana hisoblanadi.",
          },
        ]}
      />

      <PaymentModal
        open={paying}
        onClose={() => setPaying(false)}
        month={localMonthString()}
        student={paymentStudent}
        onSaved={reload}
        onReceiptError={setReceiptError}
      />

      <RefundPaymentModal
        payment={refunding}
        onClose={() => setRefunding(null)}
        onDone={reload}
        onReceiptError={setReceiptError}
      />

      <VoidPaymentModal payment={voiding} onClose={() => setVoiding(null)} onDone={reload} />

      <ConfirmDialog
        open={!!cancelling}
        title="Hisobni bekor qilish"
        confirmLabel="Bekor qilish"
        onClose={() => setCancelling(null)}
        onConfirm={async () => {
          if (!cancelling) return;
          const { ok, error } = await sendJson(url, 'POST', { action: 'cancelCharge', chargeId: cancelling.id });
          if (!ok) return error;
          await reload();
        }}
        message={
          <>
            <b className="text-fg">{cancelling ? periodLabel(cancelling) : ''}</b> uchun{' '}
            <b className="text-fg">{fmt(cancelling?.amount ?? 0)} so&apos;m</b> hisob bekor qilinadi va
            balansga qaytadi. Yozuv tarixda qoladi, avtomatik qayta hisoblanmaydi.
          </>
        }
      />

      <ConfirmDialog
        open={!!unfreezing}
        title="Muzlatishni bekor qilish"
        confirmLabel="Bekor qilish"
        danger={false}
        onClose={() => setUnfreezing(null)}
        onConfirm={async () => {
          if (!unfreezing) return;
          const { ok, error } = await sendJson(url, 'POST', { action: 'cancelFreeze', freezeId: unfreezing.id });
          if (!ok) return error;
          await reload();
        }}
        message={
          <>
            {unfreezing?.fromDate} — {unfreezing?.toDate} muzlatish bekor qilinadi. Shu kunlar uchun qaytarilgan
            summa yana hisobga qo&apos;shiladi (tuzatish yozuvi bilan).
          </>
        }
      />

      <ConfirmDialog
        open={!!removingPrice}
        title="Shaxsiy narxni o'chirish"
        onClose={() => setRemovingPrice(null)}
        onConfirm={async () => {
          if (!removingPrice) return;
          const { ok, error } = await sendJson(url, 'POST', { action: 'removePrice', priceId: removingPrice.id });
          if (!ok) return error;
          await reload();
        }}
        message={<>Keyingi hisoblar guruh yoki kurs narxi bo&apos;yicha yoziladi. Oldingi hisoblar o&apos;zgarmaydi.</>}
      />
    </div>
  );
}
