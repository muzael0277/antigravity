'use client';

import { useEffect, useState } from 'react';
import { Banknote, ChevronLeft, ChevronRight, Eye, Plus, Archive, Wallet, Users } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { localDateString, localMonthString } from '@/lib/dates';
import {
  SALARY_RATE_LABELS,
  SALARY_RATE_TYPES,
  monthLabel,
  shiftMonth,
} from '@/lib/salary';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import { uz } from '@/i18n/uz';
import type { Role } from '@prisma/client';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';
import AbsenceTab from '@/components/AbsenceTab';
import StatCard from '@/components/ui/StatCard';

interface GroupLine {
  id: string;
  name: string;
  courseName: string | null;
  isActive: boolean;
  lessons: number;
  studentCount: number;
  revenue: number;
  attendanceMarks: number;
  rate: { id: string; type: string; summary: string; range: string } | null;
  sum: number;
}

interface PaymentLine {
  id: string;
  title: string;
  amount: number;
  spentAt: string;
  salaryMonth: string | null;
}

interface PayrollRow {
  userId: string;
  fullName: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  groups: GroupLine[];
  fixed: { id: string; amount: number; summary: string } | null;
  groupsSum: number;
  accrued: number;
  paid: number;
  remainder: number;
  payments: PaymentLine[];
  adjustments: { id: string; date: string; groupName: string; kind: 'ABSENCE' | 'SUBSTITUTE'; excused: boolean; amount: number }[];
}

interface Sheet {
  month: string;
  monthLabel: string;
  teachers: PayrollRow[];
  others: PayrollRow[];
  totals: { accrued: number; paid: number; remainder: number };
}

interface RateRow {
  id: string;
  userId: string;
  type: string;
  amount: number;
  percent: number | null;
  groupId: string | null;
  courseId: string | null;
  minStudents: number | null;
  maxStudents: number | null;
  validFrom: string;
  validTo: string | null;
  note: string | null;
  archivedAt: string | null;
  summary: string;
  range: string;
  typeLabel: string;
  scope: string;
  user: { id: string; fullName: string; role: Role };
}

interface RateOptions {
  staff: { id: string; fullName: string; role: Role }[];
  groups: { id: string; name: string; teacherId: string; isActive: boolean }[];
  courses: { id: string; name: string }[];
}

interface Detail {
  monthLabel: string;
  staff: { id: string; fullName: string; role: Role };
  row: PayrollRow;
  rates: RateRow[];
}

const fmt = (n: number) => n.toLocaleString('ru-RU');
const money = (n: number) => `${fmt(n)} so'm`;

function remainderCls(n: number) {
  if (n > 0) return 'text-warning-ink';
  if (n < 0) return 'text-danger-ink';
  return 'text-success-ink';
}

export default function SalariesManager({
  canManage,
  ownOnly,
  selfId,
}: {
  canManage: boolean;
  ownOnly: boolean;
  selfId: string;
}) {
  const [month, setMonth] = useState(() => localMonthString());
  const [tab, setTab] = useState<'sheet' | 'rates' | 'tabel'>('sheet');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [rates, setRates] = useState<RateRow[]>([]);
  const [options, setOptions] = useState<RateOptions | null>(null);
  const [rateFilter, setRateFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [ratesLoading, setRatesLoading] = useState(true);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [paying, setPaying] = useState<PayrollRow | null>(null);
  const [overpay, setOverpay] = useState<{ row: PayrollRow; values: FormValues; message: string } | null>(null);
  const [rateForm, setRateForm] = useState<{ mode: 'create' } | { mode: 'edit'; rate: RateRow } | null>(null);
  const [archiving, setArchiving] = useState<RateRow | null>(null);
  const [removingPayment, setRemovingPayment] = useState<PaymentLine | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applySheet({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setSheet(data as Sheet);
      setError('');
    } else {
      setError(data?.error || 'Vedomostni yuklab bo\'lmadi');
    }
    setLoading(false);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyRates({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setRates(data.rates || []);
      setOptions(data.options || null);
    }
    setRatesLoading(false);
  }

  const ratesUrl = (userId: string, archived: boolean) => {
    const p = new URLSearchParams();
    if (userId) p.set('userId', userId);
    if (archived) p.set('archived', '1');
    return `/api/finance/salaries/rates?${p.toString()}`;
  };

  async function loadSheet(m = month) {
    setLoading(true);
    applySheet(await fetchJson(`/api/finance/salaries?month=${m}`));
  }

  async function loadRates(u = rateFilter, a = showArchived) {
    setRatesLoading(true);
    applyRates(await fetchJson(ratesUrl(u, a)));
  }

  async function openDetail(userId: string, m = month) {
    setDetailLoading(true);
    const { ok, data } = await fetchJson<Detail & { error?: string }>(
      `/api/finance/salaries/staff/${userId}?month=${m}`
    );
    setDetailLoading(false);
    if (ok) setDetail(data);
    else setError(data?.error || "Tafsilotni yuklab bo'lmadi");
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(`/api/finance/salaries?month=${localMonthString()}`).then((r) => {
      if (!ignore) applySheet(r);
    });
    fetchJson('/api/finance/salaries/rates').then((r) => {
      if (!ignore) applyRates(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  function changeMonth(m: string) {
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    setMonth(m);
    loadSheet(m);
  }

  async function refreshAfterChange() {
    await loadSheet();
    if (detail) await openDetail(detail.staff.id);
  }

  async function submitPay(row: PayrollRow, v: FormValues, confirmOverpay = false): Promise<string | void> {
    const { ok, data, error: err } = await sendJson<{ overpay?: boolean }>('/api/finance/salaries/pay', 'POST', {
      userId: row.userId,
      month,
      amount: v.amount,
      paidOn: v.paidOn,
      note: v.note,
      confirmOverpay,
    });
    if (!ok) {
      if (data?.overpay && !confirmOverpay) {
        setPaying(null);
        setOverpay({ row, values: v, message: err });
        return;
      }
      return err;
    }
    setPaying(null);
    await refreshAfterChange();
  }

  async function saveRate(v: FormValues): Promise<string | void> {
    const payload = {
      type: v.type,
      amount: v.type === 'REVENUE_PERCENT' ? 0 : v.amount,
      percent: v.type === 'REVENUE_PERCENT' ? v.percent : null,
      groupId: v.type === 'FIXED_MONTHLY' ? null : v.groupId || null,
      courseId: v.type === 'FIXED_MONTHLY' || v.groupId ? null : v.courseId || null,
      minStudents: v.type === 'FIXED_MONTHLY' ? null : v.minStudents,
      maxStudents: v.type === 'FIXED_MONTHLY' ? null : v.maxStudents,
      validFrom: v.validFrom,
      validTo: v.validTo || null,
      note: v.note,
    };
    const res =
      rateForm?.mode === 'edit'
        ? await sendJson(`/api/finance/salaries/rates/${rateForm.rate.id}`, 'PATCH', payload)
        : await sendJson('/api/finance/salaries/rates', 'POST', { ...payload, userId: v.userId });
    if (!res.ok) return res.error;
    setRateForm(null);
    await Promise.all([loadRates(), loadSheet()]);
  }

  async function archive(): Promise<string | void> {
    if (!archiving) return;
    const { ok, error: err } = await sendJson(`/api/finance/salaries/rates/${archiving.id}`, 'DELETE');
    if (!ok) return err;
    setArchiving(null);
    await Promise.all([loadRates(), loadSheet()]);
  }

  async function removePayment(): Promise<string | void> {
    if (!removingPayment) return;
    const { ok, error: err } = await sendJson(
      `/api/finance?type=expense&id=${encodeURIComponent(removingPayment.id)}`,
      'DELETE'
    );
    if (!ok) return err;
    setRemovingPayment(null);
    await refreshAfterChange();
  }

  const totals = sheet?.totals ?? { accrued: 0, paid: 0, remainder: 0 };
  const rateInitial: FormValues =
    rateForm?.mode === 'edit'
      ? {
          userId: rateForm.rate.userId,
          type: rateForm.rate.type,
          amount: String(rateForm.rate.amount || ''),
          percent: rateForm.rate.percent != null ? String(rateForm.rate.percent) : '',
          groupId: rateForm.rate.groupId || '',
          courseId: rateForm.rate.courseId || '',
          minStudents: rateForm.rate.minStudents != null ? String(rateForm.rate.minStudents) : '',
          maxStudents: rateForm.rate.maxStudents != null ? String(rateForm.rate.maxStudents) : '',
          validFrom: rateForm.rate.validFrom,
          validTo: rateForm.rate.validTo || '',
          note: rateForm.rate.note || '',
        }
      : {
          userId: options?.staff.find((s) => s.role === 'TEACHER')?.id || options?.staff[0]?.id || '',
          type: 'PER_STUDENT',
          amount: '',
          percent: '',
          groupId: '',
          courseId: '',
          minStudents: '',
          maxStudents: '',
          validFrom: month,
          validTo: '',
          note: '',
        };


  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <PageTitle
          icon={<Banknote />}
          tone="success"
          title="Ish haqi"
          description={ownOnly
              ? "Sizning oylik hisobingiz: guruhlar, stavkalar, hisoblangan va to'langan summa."
              : "O'qituvchilar va xodimlar oylik vedomosti: stavkalar bo'yicha hisoblangan, to'langan va qoldiq."}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => changeMonth(shiftMonth(month, -1))}
            aria-label="Oldingi oy"
            className="p-2 rounded-xl border border-border bg-surface hover:bg-surface-2 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="month"
            value={month}
            onChange={(e) => changeMonth(e.target.value)}
            aria-label="Oy"
            className="px-3.5 py-2 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            onClick={() => changeMonth(shiftMonth(month, 1))}
            aria-label="Keyingi oy"
            className="p-2 rounded-xl border border-border bg-surface hover:bg-surface-2 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <Tabs
        label="Ish haqi bo'limlari"
        idPrefix="salaries"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'sheet', label: `Vedomost: ${monthLabel(month)}` },
          { value: 'rates', label: 'Stavkalar' },
          ...(ownOnly ? [] : [{ value: 'tabel' as const, label: "O'rinbosarlar" }]),
        ]}
      />

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}

      {tab === 'tabel' && <AbsenceTab month={month} onChanged={loadSheet} />}

      {tab === 'sheet' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <StatCard label="Hisoblangan" value={money(totals.accrued)} icon={<Wallet />} tone="neutral" />
            <StatCard label="To'langan" value={money(totals.paid)} icon={<Wallet />} tone="success" colorValue />
            <StatCard
              label="Qoldiq"
              value={<span className={remainderCls(totals.remainder)}>{money(totals.remainder)}</span>}
              icon={<Wallet />}
              tone={totals.remainder > 0 ? 'warning' : 'neutral'}
            />
          </div>

          <PayrollTable
            title={ownOnly ? 'Mening hisobim' : "O'qituvchilar"}
            rows={sheet?.teachers ?? []}
            loading={loading}
            empty={ownOnly ? "Bu oy uchun hisob yo'q." : "Bu oy uchun o'qituvchilar yo'q."}
            canManage={canManage}
            withGroups
            onDetail={(r) => openDetail(r.userId)}
            onPay={(r) => setPaying(r)}
          />

          {!ownOnly && (
            <PayrollTable
              title="Boshqa xodimlar"
              rows={sheet?.others ?? []}
              loading={loading}
              empty={"Qat'iy oylikli boshqa xodimlar yo'q. Stavkalar bo'limida \"Qat'iy oylik\" qo'shing."}
              canManage={canManage}
              withGroups={false}
              onDetail={(r) => openDetail(r.userId)}
              onPay={(r) => setPaying(r)}
            />
          )}

          <p className="text-xs text-muted">
            Tushum = guruh bo&apos;yicha shu oy hisoblangan summa (qaytarilgani ayirilgan). Davomat = &quot;Keldi&quot; va
            &quot;Kechikdi&quot; belgilari. To&apos;langan = shu oy uchun kiritilgan ish haqi xarajatlari.
          </p>
        </>
      )}

      {tab === 'rates' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            {!ownOnly && (
              <select
                value={rateFilter}
                onChange={(e) => {
                  setRateFilter(e.target.value);
                  loadRates(e.target.value, showArchived);
                }}
                aria-label="Xodim bo'yicha filtr"
                className="px-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Barcha xodimlar</option>
                {(options?.staff ?? uniqueStaff(rates)).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({uz.roles[s.role]})
                  </option>
                ))}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-sm text-fg-2">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => {
                  setShowArchived(e.target.checked);
                  loadRates(rateFilter, e.target.checked);
                }}
              />
              Arxivni ko&apos;rsatish
            </label>
            <div className="flex-1" />
            {canManage && (
              <button
                type="button"
                onClick={() => setRateForm({ mode: 'create' })}
                className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Stavka qo&apos;shish
              </button>
            )}
          </div>
          <RatesTable
            rates={rates}
            loading={ratesLoading}
            showUser={!ownOnly}
            canManage={canManage}
            onEdit={(r) => setRateForm({ mode: 'edit', rate: r })}
            onArchive={(r) => setArchiving(r)}
          />
        </div>
      )}

      {/* Tafsilot */}
      <Modal
        open={!!detail || detailLoading}
        size="lg"
        title={detail ? `${detail.staff.fullName}: ${detail.monthLabel}` : 'Yuklanmoqda...'}
        onClose={() => {
          setDetail(null);
          setDetailLoading(false);
        }}
      >
        {!detail ? (
          <div className="space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : (
          <DetailBody
            detail={detail}
            canManage={canManage}
            isSelf={detail.staff.id === selfId}
            onPay={() => {
              const row = detail.row;
              setPaying(row);
            }}
            onRemovePayment={(p) => setRemovingPayment(p)}
          />
        )}
      </Modal>

      {/* To'lash */}
      <FormModal
        open={!!paying}
        title={`Ish haqi to'lash: ${paying?.fullName ?? ''}`}
        submitLabel="To'lash"
        onClose={() => setPaying(null)}
        onSubmit={(v) => (paying ? submitPay(paying, v) : Promise.resolve())}
        initial={{
          amount: paying && paying.remainder > 0 ? String(paying.remainder) : '',
          paidOn: localDateString(),
          note: '',
        }}
        fields={[
          {
            name: 'amount',
            label: "Summa (so'm)",
            type: 'number',
            required: true,
            min: 1,
            hint: paying
              ? `${monthLabel(month)}: hisoblangan ${money(paying.accrued)}, to'langan ${money(paying.paid)}, qoldiq ${money(paying.remainder)}`
              : undefined,
            full: true,
          },
          { name: 'paidOn', label: "To'lov sanasi", type: 'date', required: true },
          { name: 'note', label: 'Izoh', placeholder: 'Masalan: avans' },
        ]}
      />

      <ConfirmDialog
        open={!!overpay}
        title="Ortiqcha to'lov"
        danger={false}
        confirmLabel="Baribir to'lash"
        message={
          <>
            {overpay?.message}
            <br />
            <span className="text-muted">
              Ortiqcha summa keyingi hisob-kitobda inobatga olinishi uchun qoldiq manfiy bo&apos;lib ko&apos;rinadi.
            </span>
          </>
        }
        onClose={() => setOverpay(null)}
        onConfirm={async () => {
          if (!overpay) return;
          return submitPay(overpay.row, overpay.values, true);
        }}
      />

      {/* Stavka formasi */}
      <FormModal
        open={!!rateForm}
        title={
          rateForm?.mode === 'edit'
            ? `Stavkani tahrirlash: ${rateForm.rate.user.fullName}`
            : "Yangi stavka"
        }
        onClose={() => setRateForm(null)}
        onSubmit={saveRate}
        initial={rateInitial}
        fields={[
          ...(rateForm?.mode === 'edit'
            ? []
            : [
                {
                  name: 'userId',
                  label: 'Xodim',
                  type: 'select' as const,
                  required: true,
                  full: true,
                  options: (options?.staff ?? []).map((s) => ({
                    value: s.id,
                    label: `${s.fullName} (${uz.roles[s.role]})`,
                  })),
                },
              ]),
          {
            name: 'type',
            label: 'Stavka turi',
            type: 'select',
            required: true,
            full: true,
            options: SALARY_RATE_TYPES.map((t) => ({ value: t, label: SALARY_RATE_LABELS[t] })),
            hint: "Guruhga bog'liq turlar faqat o'qituvchiga. Boshqa xodimlarga \"Qat'iy oylik\".",
          },
          {
            name: 'amount',
            label: "Summa (so'm)",
            type: 'number',
            required: true,
            min: 1,
            showIf: (v) => v.type !== 'REVENUE_PERCENT',
            hint: 'O\'quvchi / davomat belgisi / oy uchun',
          },
          {
            name: 'percent',
            label: 'Foiz (%)',
            type: 'number',
            required: true,
            min: 0,
            showIf: (v) => v.type === 'REVENUE_PERCENT',
            hint: 'Guruhning oylik tushumidan',
          },
          {
            name: 'groupId',
            label: 'Guruh (ixtiyoriy)',
            type: 'select',
            showIf: (v) => v.type !== 'FIXED_MONTHLY',
            optionsFor: (v) => [
              { value: '', label: 'Barcha guruhlar' },
              ...(options?.groups ?? [])
                .filter((g) => g.teacherId === (rateForm?.mode === 'edit' ? rateForm.rate.userId : v.userId))
                .map((g) => ({ value: g.id, label: `${g.name}${g.isActive ? '' : ' — arxiv'}` })),
            ],
          },
          {
            name: 'courseId',
            label: 'Kurs (ixtiyoriy)',
            type: 'select',
            showIf: (v) => v.type !== 'FIXED_MONTHLY' && !v.groupId,
            options: [
              { value: '', label: 'Barcha kurslar' },
              ...(options?.courses ?? []).map((c) => ({ value: c.id, label: c.name })),
            ],
          },
          {
            name: 'minStudents',
            label: "O'quvchilar soni: dan",
            type: 'number',
            min: 0,
            showIf: (v) => v.type !== 'FIXED_MONTHLY',
            hint: "Bo'sh = cheklanmagan",
          },
          {
            name: 'maxStudents',
            label: "O'quvchilar soni: gacha",
            type: 'number',
            min: 0,
            showIf: (v) => v.type !== 'FIXED_MONTHLY',
            hint: "Bo'sh = cheklanmagan",
          },
          { name: 'validFrom', label: 'Amal qiladi (oydan)', type: 'month', required: true },
          { name: 'validTo', label: 'Amal qiladi (oygacha)', type: 'month', hint: "Bo'sh = muddatsiz" },
          { name: 'note', label: 'Izoh', type: 'textarea' },
        ]}
      />

      <ConfirmDialog
        open={!!archiving}
        title="Stavkani arxivlash"
        danger={false}
        confirmLabel="Arxivlash"
        message={
          <>
            <b>{archiving?.user.fullName}</b>: {archiving?.typeLabel}, {archiving?.summary}.
            <br />
            Stavka o&apos;chirilmaydi: joriy oydan boshlab qo&apos;llanilmaydi, o&apos;tgan oylar hisobi o&apos;zgarmaydi.
          </>
        }
        onClose={() => setArchiving(null)}
        onConfirm={archive}
      />

      <ConfirmDialog
        open={!!removingPayment}
        title="To'lovni o'chirish"
        message={
          <>
            <b>{removingPayment?.title}</b>: {removingPayment ? money(removingPayment.amount) : ''}. Xarajat yozuvi
            o&apos;chiriladi.
          </>
        }
        onClose={() => setRemovingPayment(null)}
        onConfirm={removePayment}
      />
    </div>
  );
}

function uniqueStaff(rates: RateRow[]) {
  const map = new Map<string, RateRow['user']>();
  for (const r of rates) map.set(r.user.id, r.user);
  return [...map.values()];
}

function PayrollTable({
  title,
  rows,
  loading,
  empty,
  canManage,
  withGroups,
  onDetail,
  onPay,
}: {
  title: string;
  rows: PayrollRow[];
  loading: boolean;
  empty: string;
  canManage: boolean;
  withGroups: boolean;
  onDetail: (r: PayrollRow) => void;
  onPay: (r: PayrollRow) => void;
}) {
  return (
    <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-border-subtle flex items-center gap-2">
        <Users className="w-4 h-4 text-muted" />
        <h2 className="text-sm font-bold text-fg">{title}</h2>
        {!loading && <span className="text-xs text-muted">({rows.length})</span>}
      </div>
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded-xl skeleton-shimmer" />
          <div className="h-10 rounded-xl skeleton-shimmer" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState compact title={empty} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">Xodim</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">
                  {withGroups ? 'Guruhlar va stavkalar' : "Qat'iy oylik"}
                </th>
                <th scope="col" className="px-5 py-3 font-semibold text-right">Hisoblangan</th>
                <th scope="col" className="px-5 py-3 font-semibold text-right hidden sm:table-cell">To&apos;langan</th>
                <th scope="col" className="px-5 py-3 font-semibold text-right">Qoldiq</th>
                <th scope="col" className="px-3 py-3">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.map((r) => (
                <tr key={r.userId} className={r.isActive ? '' : 'opacity-60'}>
                  <td className="px-5 py-3 font-medium text-fg">
                    {r.fullName}
                    <div className="text-xs text-muted font-normal">{uz.roles[r.role]}</div>
                  </td>
                  <td className="px-5 py-3 text-fg-2 hidden md:table-cell">
                    {withGroups ? (
                      <div className="space-y-0.5">
                        {r.groups.length === 0 && !r.fixed && <span className="text-muted">—</span>}
                        {r.groups.map((g) => (
                          <div key={g.id} className="text-xs">
                            <span className="font-medium text-fg-2">{g.name}</span>{' '}
                            {g.rate ? (
                              <span className="text-muted">
                                · {g.rate.summary}
                                {g.rate.range ? ` (${g.rate.range})` : ''}
                              </span>
                            ) : (
                              <span className="text-warning-ink">· stavka yo&apos;q</span>
                            )}
                          </div>
                        ))}
                        {r.fixed && (
                          <div className="text-xs text-muted">Qat&apos;iy oylik: {r.fixed.summary}</div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs">{r.fixed ? r.fixed.summary : '—'}</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">{money(r.accrued)}</td>
                  <td className="px-5 py-3 text-right text-success-ink whitespace-nowrap hidden sm:table-cell">
                    {money(r.paid)}
                  </td>
                  <td className={`px-5 py-3 text-right font-bold whitespace-nowrap ${remainderCls(r.remainder)}`}>
                    {money(r.remainder)}
                  </td>
                  <td className="px-3 py-1.5">
                    <RowActions>
                      <IconButton label="Tafsilot" onClick={() => onDetail(r)}>
                        <Eye className="w-4 h-4" />
                      </IconButton>
                      {canManage && (
                        <IconButton label="To'lash" tone="success" onClick={() => onPay(r)}>
                          <Wallet className="w-4 h-4" />
                        </IconButton>
                      )}
                    </RowActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RatesTable({
  rates,
  loading,
  showUser,
  canManage,
  onEdit,
  onArchive,
}: {
  rates: RateRow[];
  loading: boolean;
  showUser: boolean;
  canManage: boolean;
  onEdit: (r: RateRow) => void;
  onArchive: (r: RateRow) => void;
}) {
  return (
    <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded-xl skeleton-shimmer" />
          <div className="h-10 rounded-xl skeleton-shimmer" />
        </div>
      ) : rates.length === 0 ? (
        <EmptyState compact title={<>Stavkalar yo&apos;q.</>} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
              <tr>
                {showUser && <th scope="col" className="px-5 py-3 font-semibold">Xodim</th>}
                <th scope="col" className="px-5 py-3 font-semibold">Turi</th>
                <th scope="col" className="px-5 py-3 font-semibold">Stavka</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Doira</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Guruh hajmi</th>
                <th scope="col" className="px-5 py-3 font-semibold hidden sm:table-cell">Amal qiladi</th>
                {canManage && (
                  <th scope="col" className="px-3 py-3">
                    <span className="sr-only">Amallar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rates.map((r) => (
                <tr key={r.id} className={r.archivedAt ? 'opacity-60' : ''}>
                  {showUser && <td className="px-5 py-3 font-medium text-fg">{r.user.fullName}</td>}
                  <td className="px-5 py-3 text-fg-2">
                    {r.typeLabel}
                    {r.archivedAt && (
                      <span className="ml-2 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-3 text-fg-2">
                        Arxiv
                      </span>
                    )}
                    {r.note && <div className="text-xs text-muted">{r.note}</div>}
                  </td>
                  <td className="px-5 py-3 font-semibold whitespace-nowrap">{r.summary}</td>
                  <td className="px-5 py-3 text-fg-2 hidden md:table-cell">{r.scope}</td>
                  <td className="px-5 py-3 text-fg-2 hidden md:table-cell">{r.range || '—'}</td>
                  <td className="px-5 py-3 text-fg-2 hidden sm:table-cell whitespace-nowrap">
                    {monthLabel(r.validFrom)} — {r.validTo ? monthLabel(r.validTo) : 'muddatsiz'}
                  </td>
                  {canManage && (
                    <td className="px-3 py-1.5">
                      {!r.archivedAt && (
                        <RowActions onEdit={() => onEdit(r)}>
                          <IconButton label="Arxivlash" tone="danger" onClick={() => onArchive(r)}>
                            <Archive className="w-4 h-4" />
                          </IconButton>
                        </RowActions>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DetailBody({
  detail,
  canManage,
  isSelf,
  onPay,
  onRemovePayment,
}: {
  detail: Detail;
  canManage: boolean;
  isSelf: boolean;
  onPay: () => void;
  onRemovePayment: (p: PaymentLine) => void;
}) {
  const { row } = detail;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="p-3 rounded-xl bg-surface-2">
          <p className="text-[11px] text-muted">Hisoblangan</p>
          <p className="text-sm font-bold text-fg">{money(row.accrued)}</p>
        </div>
        <div className="p-3 rounded-xl bg-success-soft">
          <p className="text-[11px] text-muted">To&apos;langan</p>
          <p className="text-sm font-bold text-success-ink">{money(row.paid)}</p>
        </div>
        <div className="p-3 rounded-xl bg-warning-soft">
          <p className="text-[11px] text-muted">Qoldiq</p>
          <p className={`text-sm font-bold ${remainderCls(row.remainder)}`}>{money(row.remainder)}</p>
        </div>
      </div>

      {(row.groups.length > 0 || detail.staff.role === 'TEACHER') && (
        <section>
          <h3 className="text-sm font-bold text-fg mb-2">Guruhlar bo&apos;yicha hisob</h3>
          {row.groups.length === 0 ? (
            <p className="text-sm text-muted">Bu oyda guruhlar yo&apos;q.</p>
          ) : (
            <div className="relative overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">Guruh</th>
                    <th scope="col" className="px-3 py-2 font-semibold text-right">O&apos;quvchilar</th>
                    <th scope="col" className="px-3 py-2 font-semibold text-right">Tushum</th>
                    <th scope="col" className="px-3 py-2 font-semibold text-right">Davomat</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Stavka</th>
                    <th scope="col" className="px-3 py-2 font-semibold text-right">Summa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {row.groups.map((g) => (
                    <tr key={g.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-fg">{g.name}</div>
                        <div className="text-muted">
                          {g.courseName || ''} · {g.lessons} ta dars
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">{g.studentCount}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{fmt(g.revenue)}</td>
                      <td className="px-3 py-2 text-right">{g.attendanceMarks}</td>
                      <td className="px-3 py-2">
                        {g.rate ? (
                          <>
                            {g.rate.summary}
                            {g.rate.range && <div className="text-muted">{g.rate.range}</div>}
                          </>
                        ) : (
                          <span className="text-warning-ink">stavka yo&apos;q</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">{fmt(g.sum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {row.adjustments.length > 0 && (
        <section>
          <h3 className="text-sm font-bold text-fg mb-2">Tabel va o&apos;rinbosarlik</h3>
          <ul className="space-y-1 text-sm">
            {row.adjustments.map((a) => (
              <li key={`${a.id}-${a.kind}`} className="flex justify-between gap-3">
                <span className="text-fg-2 min-w-0">
                  {a.date} · {a.groupName} · {a.kind === 'SUBSTITUTE' ? "o'rinbosarlik" : a.excused ? 'kelmadi (S)' : 'kelmadi (-)'}
                </span>
                <span className="font-semibold whitespace-nowrap">{money(a.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="text-sm font-bold text-fg mb-2">Qat&apos;iy oylik</h3>
        <p className="text-sm text-fg-2">{row.fixed ? `${row.fixed.summary}` : "Qat'iy oylik belgilanmagan."}</p>
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold text-fg">To&apos;lovlar</h3>
          {canManage && (
            <button
              type="button"
              onClick={onPay}
              className="px-3 py-1.5 rounded-lg bg-success hover:bg-success-hover text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              To&apos;lash
            </button>
          )}
        </div>
        {row.payments.length === 0 ? (
          <p className="text-sm text-muted">Bu oy uchun to&apos;lov yo&apos;q.</p>
        ) : (
          <ul className="divide-y divide-border-subtle border border-border rounded-xl">
            {row.payments.map((p) => (
              <li key={p.id} className="px-3 py-2 flex items-center justify-between gap-3 text-sm">
                <div>
                  <div className="text-fg">{p.title}</div>
                  <div className="text-xs text-muted">{new Date(p.spentAt).toLocaleDateString('ru-RU')}</div>
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-success-ink whitespace-nowrap">{money(p.amount)}</span>
                  {canManage && <RowActions onDelete={() => onRemovePayment(p)} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="text-sm font-bold text-fg mb-2">
          {isSelf ? 'Mening stavkalarim' : 'Stavkalar'}
        </h3>
        {detail.rates.length === 0 ? (
          <p className="text-sm text-muted">Stavka belgilanmagan.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {detail.rates.map((r) => (
              <li key={r.id} className={r.archivedAt ? 'text-muted' : 'text-fg-2'}>
                {r.typeLabel}: <b>{r.summary}</b>
                {r.range ? `, ${r.range}` : ''} · {r.scope} · {monthLabel(r.validFrom)} —{' '}
                {r.validTo ? monthLabel(r.validTo) : 'muddatsiz'}
                {r.archivedAt ? ' (arxiv)' : ''}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
