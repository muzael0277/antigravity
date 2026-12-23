'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, BellRing, CalendarClock, Search, Send, Users, Wallet } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import RunChargesButton from '@/components/RunChargesButton';
import OpeningDebtImport from '@/components/OpeningDebtImport';
import DebtorDetailDialog, { STATUS_TONE } from '@/components/debtors/DebtorDetailDialog';
import RemindDialog from '@/components/debtors/RemindDialog';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { CONTACT_STATUSES, CONTACT_STATUS_LABELS, type ContactStatus } from '@/lib/billing';
import type { AgingKey } from '@/lib/debt-aging';
import { fmtDate, fmtIsoDate } from '@/components/student/parts';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import StatCard from '@/components/ui/StatCard';

interface DebtorRow {
  id: string;
  fullName: string;
  phone: string | null;
  studentCode?: string | null;
  isActive: boolean;
  groups: { id: string; name: string; teacher: string }[];
  debt: number;
  openingDebt: number;
  lastPaymentAt: string | null;
  contactStatus: ContactStatus;
  note: string | null;
  ageDays: number;
  agingBucket: AgingKey;
  responsibleName: string | null;
  lastContactAt: string | null;
  nextContactAt: string | null;
  promisedDate: string | null;
  followUpDue: boolean;
  brokenPromise: boolean;
  lastReminderAt: string | null;
  partialPaid: boolean;
}

interface Option {
  id: string;
  name?: string;
  fullName?: string;
  isActive?: boolean;
}

interface AgingRow {
  key: AgingKey;
  label: string;
  amount: number;
  students: number;
}

interface Filters {
  q: string;
  groupId: string;
  teacherId: string;
  status: string;
  responsibleId: string;
  bucket: AgingKey | '';
  followUp: '' | 'due' | 'broken';
}

const EMPTY: Filters = { q: '', groupId: '', teacherId: '', status: '', responsibleId: '', bucket: '', followUp: '' };

const fmt = (n: number) => n.toLocaleString('ru-RU');

const selectCls =
  'px-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';

function queryOf(f: Filters) {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  for (const k of ['groupId', 'teacherId', 'status', 'responsibleId', 'bucket', 'followUp'] as const) {
    if (f[k]) p.set(k, f[k]);
  }
  return `/api/finance/debtors?${p.toString()}`;
}

export default function DebtorsManager({
  canManage,
  canImport = false,
  canRemind = false,
}: {
  canManage: boolean;
  canImport?: boolean;
  canRemind?: boolean;
}) {
  const [rows, setRows] = useState<DebtorRow[]>([]);
  const [count, setCount] = useState(0);
  const [totalDebt, setTotalDebt] = useState(0);
  const [aging, setAging] = useState<AgingRow[]>([]);
  const [followUpDue, setFollowUpDue] = useState(0);
  const [brokenPromises, setBrokenPromises] = useState(0);
  const [managers, setManagers] = useState<{ id: string; fullName: string }[]>([]);
  const [groups, setGroups] = useState<Option[]>([]);
  const [teachers, setTeachers] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [remindIds, setRemindIds] = useState<string[] | null>(null);
  const [notice, setNotice] = useState('');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function apply({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setRows(data.rows || []);
      setCount(data.count || 0);
      setTotalDebt(data.totalDebt || 0);
      setAging(data.aging || []);
      setFollowUpDue(data.followUpDue || 0);
      setBrokenPromises(data.brokenPromises || 0);
      setManagers(data.managers || []);
      setGroups(data.groups || []);
      setTeachers(data.teachers || []);
    }
    setLoading(false);
  }

  async function load(next: Filters = filters) {
    setLoading(true);
    apply(await fetchJson(queryOf(next)));
  }

  function change(patch: Partial<Filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    load(next);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(queryOf(EMPTY)).then((r) => {
      if (!ignore) apply(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  // Faqat ko'rinib turgan qatorlardagi tanlov hisobga olinadi
  const chosen = useMemo(() => rows.filter((r) => selected.has(r.id)).map((r) => r.id), [rows, selected]);
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const hasFilter = Object.entries(filters).some(([k, v]) => k !== 'q' && !!v) || !!filters.q.trim();

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <PageTitle
          icon={<AlertCircle />}
          tone="danger"
          title="Qarzdorlar"
          description={<>Balansi manfiy o&apos;quvchilar: bog&apos;lanish, va&apos;da, qarz yoshi va eslatmalar bir joyda.</>}
        />
        {(canManage || canImport) && (
          <div className="flex flex-wrap items-start gap-2">
            {canImport && <OpeningDebtImport onDone={() => load()} />}
            {canManage && <RunChargesButton onDone={() => load()} />}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Qarzdorlar soni" value={<>{count} ta</>} icon={<Users />} tone="danger" colorValue />
        <StatCard label="Jami qarz" value={<>{fmt(totalDebt)} so&apos;m</>} icon={<Wallet />} tone="danger" colorValue />
        <button
          type="button"
          onClick={() => change({ followUp: filters.followUp === 'due' ? '' : 'due' })}
          aria-pressed={filters.followUp === 'due'}
          className="text-left cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-primary"
        >
          <StatCard label="Bog'lanish vaqti kelgan" value={<>{followUpDue} ta</>} icon={<CalendarClock />} tone="warning" colorValue />
        </button>
        <button
          type="button"
          onClick={() => change({ followUp: filters.followUp === 'broken' ? '' : 'broken' })}
          aria-pressed={filters.followUp === 'broken'}
          className="text-left cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-primary"
        >
          <StatCard label="Buzilgan va'dalar" value={<>{brokenPromises} ta</>} icon={<BellRing />} tone="danger" colorValue />
        </button>
      </div>

      <section aria-label="Qarz yoshi" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {aging.map((a) => {
          const active = filters.bucket === a.key;
          return (
            <button
              key={a.key}
              type="button"
              onClick={() => change({ bucket: active ? '' : a.key })}
              aria-pressed={active}
              data-testid={`aging-${a.key}`}
              className={`text-left rounded-xl border px-3.5 py-2.5 cursor-pointer transition ${
                active ? 'border-primary bg-primary-soft' : 'border-border bg-surface hover:bg-surface-2'
              }`}
            >
              <div className="text-xs text-muted">{a.label}</div>
              <div className="text-sm font-bold text-fg">{fmt(a.amount)} so&apos;m</div>
              <div className="text-xs text-fg-2">{a.students} ta o&apos;quvchi</div>
            </button>
          );
        })}
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
        className="flex flex-col md:flex-row md:flex-wrap gap-3"
      >
        <div className="relative flex-1 min-w-56">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            placeholder="Ism, ID yoki telefon bo'yicha qidirish..."
            aria-label="Qarzdorlarni qidirish"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <select value={filters.groupId} onChange={(e) => change({ groupId: e.target.value })} aria-label="Guruh bo'yicha filtr" className={selectCls}>
          <option value="">Barcha guruhlar</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
              {g.isActive === false ? ' (arxiv)' : ''}
            </option>
          ))}
        </select>
        <select value={filters.teacherId} onChange={(e) => change({ teacherId: e.target.value })} aria-label="O'qituvchi bo'yicha filtr" className={selectCls}>
          <option value="">Barcha o&apos;qituvchilar</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </select>
        <select value={filters.status} onChange={(e) => change({ status: e.target.value })} aria-label="Bog'lanish holati bo'yicha filtr" className={selectCls}>
          <option value="">Barcha holatlar</option>
          {CONTACT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {CONTACT_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select value={filters.responsibleId} onChange={(e) => change({ responsibleId: e.target.value })} aria-label="Mas'ul menejer bo'yicha filtr" className={selectCls}>
          <option value="">Barcha mas&apos;ullar</option>
          <option value="NONE">Mas&apos;ulsiz</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.fullName}
            </option>
          ))}
        </select>
        <button type="submit" className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold cursor-pointer">
          Qidirish
        </button>
        {hasFilter && (
          <Button
            variant="ghost"
            onClick={() => {
              setFilters(EMPTY);
              load(EMPTY);
            }}
          >
            Tozalash
          </Button>
        )}
      </form>

      {notice && (
        <p role="status" className="text-sm rounded-xl bg-success-soft text-success-ink px-3.5 py-2.5">
          {notice}
        </p>
      )}

      {canRemind && chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary-line bg-primary-soft px-3.5 py-2.5">
          <span className="text-sm font-medium text-primary-ink">{chosen.length} ta tanlandi</span>
          <Button size="sm" icon={<Send className="w-4 h-4" />} onClick={() => setRemindIds(chosen)}>
            Eslatma yuborish
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Tanlovni bekor qilish
          </Button>
        </div>
      )}

      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState compact title={<>Qarzdor o&apos;quvchilar yo&apos;q.</>} />
        ) : (
          <div className="relative overflow-x-auto relative">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  {canRemind && (
                    <th scope="col" className="pl-4 pr-1 py-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Hammasini tanlash"
                        checked={allChosen}
                        onChange={() => setSelected(allChosen ? new Set() : new Set(rows.map((r) => r.id)))}
                      />
                    </th>
                  )}
                  <th scope="col" className="px-4 py-3 font-semibold">O&apos;quvchi</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Qarz</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Qarz yoshi</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Holat</th>
                  <th scope="col" className="px-4 py-3 font-semibold hidden md:table-cell">Mas&apos;ul</th>
                  <th scope="col" className="px-4 py-3 font-semibold hidden lg:table-cell">Oxirgi / keyingi</th>
                  <th scope="col" className="px-4 py-3 font-semibold hidden lg:table-cell">Va&apos;da</th>
                  <th scope="col" className="px-3 py-3">
                    <span className="sr-only">Amallar</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {rows.map((r) => (
                  <tr key={r.id} className={r.isActive ? '' : 'opacity-60'}>
                    {canRemind && (
                      <td className="pl-4 pr-1 py-3">
                        <input
                          type="checkbox"
                          aria-label={`${r.fullName} ni tanlash`}
                          checked={selected.has(r.id)}
                          onChange={() => toggle(r.id)}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-medium text-fg">
                      <Link href={`/dashboard/students/${r.id}?tab=payments`} className="hover:text-primary-ink hover:underline">
                        {r.fullName}
                      </Link>
                      {r.studentCode && (
                        <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-surface-2 text-[11px] font-mono font-semibold text-fg-2 align-middle">
                          {r.studentCode}
                        </span>
                      )}
                      <div className="text-xs text-muted">
                        {r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : '—'}
                        {r.groups.length > 0 && <span className="hidden md:inline"> · {r.groups.map((g) => g.name).join(', ')}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-bold text-danger-ink whitespace-nowrap">
                      -{fmt(r.debt)} so&apos;m
                      {r.openingDebt > 0 && (
                        <span className="block text-[11px] font-medium text-muted">eski qarz: {fmt(r.openingDebt)}</span>
                      )}
                      {r.partialPaid && <span className="block text-[11px] font-medium text-success-ink">qisman to&apos;langan</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={r.ageDays > 60 ? 'danger' : r.ageDays > 0 ? 'warning' : 'neutral'}>
                        {r.ageDays > 0 ? `${r.ageDays} kun` : 'muddati kelmagan'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[r.contactStatus]}>{CONTACT_STATUS_LABELS[r.contactStatus]}</Badge>
                      {r.followUpDue && <span className="block text-[11px] text-warning-ink mt-0.5">bog&apos;lanish kerak</span>}
                    </td>
                    <td className="px-4 py-3 text-fg-2 hidden md:table-cell">{r.responsibleName || '—'}</td>
                    <td className="px-4 py-3 text-xs text-muted hidden lg:table-cell whitespace-nowrap">
                      {fmtIsoDate(r.lastContactAt)} / {fmtDate(r.nextContactAt)}
                    </td>
                    <td className="px-4 py-3 text-xs hidden lg:table-cell whitespace-nowrap">
                      {r.promisedDate ? (
                        <span className={r.brokenPromise ? 'text-danger-ink font-semibold' : 'text-fg-2'}>
                          {fmtDate(r.promisedDate)}
                          {r.brokenPromise ? ' (buzilgan)' : ''}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setOpenId(r.id)} aria-label={`${r.fullName}: bog'lanish kartochkasi`}>
                        Ochish
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DebtorDetailDialog studentId={openId} canEdit={canManage} onClose={() => setOpenId(null)} onChanged={() => load()} />
      <RemindDialog
        studentIds={remindIds}
        onClose={() => setRemindIds(null)}
        onDone={(s) => {
          setRemindIds(null);
          setSelected(new Set());
          setNotice(`Eslatma navbatga qo'yildi: ${s.reminded} ta qarzdor, ${s.messages} ta xabar.`);
          load();
        }}
      />
    </div>
  );
}
