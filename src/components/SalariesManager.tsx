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
  if (n > 0) return 'text-amber-600';
  if (n < 0) return 'text-rose-600';
  return 'text-emerald-600';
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
  const [tab, setTab] = useState<'sheet' | 'rates'>('sheet');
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

  const staffName = (id: string) => options?.staff.find((s) => s.id === id)?.fullName ?? '';

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Banknote className="w-6 h-6 text-emerald-600" />
            Ish haqi
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {ownOnly
              ? "Sizning oylik hisobingiz: guruhlar, stavkalar, hisoblangan va to'langan summa."
              : "O'qituvchilar va xodimlar oylik vedomosti: stavkalar bo'yicha hisoblangan, to'langan va qoldiq."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => changeMonth(shiftMonth(month, -1))}
            aria-label="Oldingi oy"
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="month"
            value={month}
            onChange={(e) => changeMonth(e.target.value)}
            aria-label="Oy"
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none"
          />
          <button
            type="button"
            onClick={() => changeMonth(shiftMonth(month, 1))}
            aria-label="Keyingi oy"
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex gap-2 border-b border-slate-200">
        {[
          { key: 'sheet' as const, label: `Vedomost: ${monthLabel(month)}` },
          { key: 'rates' as const, label: 'Stavkalar' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px cursor-pointer ${
              tab === t.key
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {tab === 'sheet' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {[
              { label: 'Hisoblangan', value: totals.accrued, cls: 'text-slate-900' },
              { label: "To'langan", value: totals.paid, cls: 'text-emerald-600' },
              { label: 'Qoldiq', value: totals.remainder, cls: remainderCls(totals.remainder) },
            ].map((c) => (
              <div key={c.label} className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
                <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
                  <Wallet className="w-4 h-4 text-slate-400" />
                  {c.label}
                </p>
                <p className={`text-lg sm:text-2xl font-bold mt-2 break-words ${c.cls}`}>{money(c.value)}</p>
              </div>
            ))}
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

          <p className="text-xs text-slate-400">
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
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none"
              >
                <option value="">Barcha xodimlar</option>
                {(options?.staff ?? uniqueStaff(rates)).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({uz.roles[s.role]})
                  </option>
                ))}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-sm text-slate-600">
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
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
            <span className="text-slate-500">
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
            options: [
              { value: '', label: 'Barcha guruhlar' },
              ...(options?.groups ?? []).map((g) => ({
                value: g.id,
                label: `${g.name}${staffName(g.teacherId) ? ` (${staffName(g.teacherId)})` : ''}${g.isActive ? '' : ' — arxiv'}`,
              })),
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
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
        <Users className="w-4 h-4 text-slate-400" />
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {!loading && <span className="text-xs text-slate-400">({rows.length})</span>}
      </div>
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded-xl skeleton-shimmer" />
          <div className="h-10 rounded-xl skeleton-shimmer" />
        </div>
      ) : rows.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">{empty}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Xodim</th>
                <th className="px-5 py-3 font-semibold hidden md:table-cell">
                  {withGroups ? 'Guruhlar va stavkalar' : "Qat'iy oylik"}
                </th>
                <th className="px-5 py-3 font-semibold text-right">Hisoblangan</th>
                <th className="px-5 py-3 font-semibold text-right hidden sm:table-cell">To&apos;langan</th>
                <th className="px-5 py-3 font-semibold text-right">Qoldiq</th>
                <th className="px-3 py-3">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.userId} className={r.isActive ? '' : 'opacity-60'}>
                  <td className="px-5 py-3 font-medium text-slate-900">
                    {r.fullName}
                    <div className="text-xs text-slate-500 font-normal">{uz.roles[r.role]}</div>
                  </td>
                  <td className="px-5 py-3 text-slate-600 hidden md:table-cell">
                    {withGroups ? (
                      <div className="space-y-0.5">
                        {r.groups.length === 0 && !r.fixed && <span className="text-slate-400">—</span>}
                        {r.groups.map((g) => (
                          <div key={g.id} className="text-xs">
                            <span className="font-medium text-slate-700">{g.name}</span>{' '}
                            {g.rate ? (
                              <span className="text-slate-500">
                                · {g.rate.summary}
                                {g.rate.range ? ` (${g.rate.range})` : ''}
                              </span>
                            ) : (
                              <span className="text-amber-600">· stavka yo&apos;q</span>
                            )}
                          </div>
                        ))}
                        {r.fixed && (
                          <div className="text-xs text-slate-500">Qat&apos;iy oylik: {r.fixed.summary}</div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs">{r.fixed ? r.fixed.summary : '—'}</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">{money(r.accrued)}</td>
                  <td className="px-5 py-3 text-right text-emerald-600 whitespace-nowrap hidden sm:table-cell">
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
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded-xl skeleton-shimmer" />
          <div className="h-10 rounded-xl skeleton-shimmer" />
        </div>
      ) : rates.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">Stavkalar yo&apos;q.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                {showUser && <th className="px-5 py-3 font-semibold">Xodim</th>}
                <th className="px-5 py-3 font-semibold">Turi</th>
                <th className="px-5 py-3 font-semibold">Stavka</th>
                <th className="px-5 py-3 font-semibold hidden md:table-cell">Doira</th>
                <th className="px-5 py-3 font-semibold hidden md:table-cell">Guruh hajmi</th>
                <th className="px-5 py-3 font-semibold hidden sm:table-cell">Amal qiladi</th>
                {canManage && (
                  <th className="px-3 py-3">
                    <span className="sr-only">Amallar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rates.map((r) => (
                <tr key={r.id} className={r.archivedAt ? 'opacity-60' : ''}>
                  {showUser && <td className="px-5 py-3 font-medium text-slate-900">{r.user.fullName}</td>}
                  <td className="px-5 py-3 text-slate-700">
                    {r.typeLabel}
                    {r.archivedAt && (
                      <span className="ml-2 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                        Arxiv
                      </span>
                    )}
                    {r.note && <div className="text-xs text-slate-400">{r.note}</div>}
                  </td>
                  <td className="px-5 py-3 font-semibold whitespace-nowrap">{r.summary}</td>
                  <td className="px-5 py-3 text-slate-600 hidden md:table-cell">{r.scope}</td>
                  <td className="px-5 py-3 text-slate-600 hidden md:table-cell">{r.range || '—'}</td>
                  <td className="px-5 py-3 text-slate-600 hidden sm:table-cell whitespace-nowrap">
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
        <div className="p-3 rounded-xl bg-slate-50">
          <p className="text-[11px] text-slate-500">Hisoblangan</p>
          <p className="text-sm font-bold text-slate-900">{money(row.accrued)}</p>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50">
          <p className="text-[11px] text-slate-500">To&apos;langan</p>
          <p className="text-sm font-bold text-emerald-700">{money(row.paid)}</p>
        </div>
        <div className="p-3 rounded-xl bg-amber-50">
          <p className="text-[11px] text-slate-500">Qoldiq</p>
          <p className={`text-sm font-bold ${remainderCls(row.remainder)}`}>{money(row.remainder)}</p>
        </div>
      </div>

      {(row.groups.length > 0 || detail.staff.role === 'TEACHER') && (
        <section>
          <h3 className="text-sm font-bold text-slate-900 mb-2">Guruhlar bo&apos;yicha hisob</h3>
          {row.groups.length === 0 ? (
            <p className="text-sm text-slate-500">Bu oyda guruhlar yo&apos;q.</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Guruh</th>
                    <th className="px-3 py-2 font-semibold text-right">O&apos;quvchilar</th>
                    <th className="px-3 py-2 font-semibold text-right">Tushum</th>
                    <th className="px-3 py-2 font-semibold text-right">Davomat</th>
                    <th className="px-3 py-2 font-semibold">Stavka</th>
                    <th className="px-3 py-2 font-semibold text-right">Summa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {row.groups.map((g) => (
                    <tr key={g.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{g.name}</div>
                        <div className="text-slate-400">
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
                            {g.rate.range && <div className="text-slate-400">{g.rate.range}</div>}
                          </>
                        ) : (
                          <span className="text-amber-600">stavka yo&apos;q</span>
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

      <section>
        <h3 className="text-sm font-bold text-slate-900 mb-2">Qat&apos;iy oylik</h3>
        <p className="text-sm text-slate-600">{row.fixed ? `${row.fixed.summary}` : "Qat'iy oylik belgilanmagan."}</p>
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold text-slate-900">To&apos;lovlar</h3>
          {canManage && (
            <button
              type="button"
              onClick={onPay}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              To&apos;lash
            </button>
          )}
        </div>
        {row.payments.length === 0 ? (
          <p className="text-sm text-slate-500">Bu oy uchun to&apos;lov yo&apos;q.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {row.payments.map((p) => (
              <li key={p.id} className="px-3 py-2 flex items-center justify-between gap-3 text-sm">
                <div>
                  <div className="text-slate-800">{p.title}</div>
                  <div className="text-xs text-slate-400">{new Date(p.spentAt).toLocaleDateString('ru-RU')}</div>
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-emerald-700 whitespace-nowrap">{money(p.amount)}</span>
                  {canManage && <RowActions onDelete={() => onRemovePayment(p)} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="text-sm font-bold text-slate-900 mb-2">
          {isSelf ? 'Mening stavkalarim' : 'Stavkalar'}
        </h3>
        {detail.rates.length === 0 ? (
          <p className="text-sm text-slate-500">Stavka belgilanmagan.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {detail.rates.map((r) => (
              <li key={r.id} className={r.archivedAt ? 'text-slate-400' : 'text-slate-700'}>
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
