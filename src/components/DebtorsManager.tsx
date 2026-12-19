'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Search, Users, Wallet } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import RowActions from '@/components/ui/RowActions';
import RunChargesButton from '@/components/RunChargesButton';
import OpeningDebtImport from '@/components/OpeningDebtImport';
import { CONTACT_STATUSES, CONTACT_STATUS_LABELS, type ContactStatus } from '@/lib/billing';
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
}

interface Option {
  id: string;
  name?: string;
  fullName?: string;
  isActive?: boolean;
}

const STATUS_CLS: Record<ContactStatus, string> = {
  NONE: 'bg-surface-3 text-fg-2',
  CALLED: 'bg-primary-soft text-primary-ink',
  PROMISED: 'bg-success-soft text-success-ink',
  NO_ANSWER: 'bg-warning-soft text-warning-ink',
  REFUSED: 'bg-danger-soft text-danger-ink',
};

const fmt = (n: number) => n.toLocaleString('ru-RU');

export default function DebtorsManager({ canManage, canImport = false }: { canManage: boolean; canImport?: boolean }) {
  const [rows, setRows] = useState<DebtorRow[]>([]);
  const [count, setCount] = useState(0);
  const [totalDebt, setTotalDebt] = useState(0);
  const [groups, setGroups] = useState<Option[]>([]);
  const [teachers, setTeachers] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [editing, setEditing] = useState<DebtorRow | null>(null);

  const url = (query: string, g: string, t: string) => {
    const p = new URLSearchParams();
    if (query.trim()) p.set('q', query.trim());
    if (g) p.set('groupId', g);
    if (t) p.set('teacherId', t);
    return `/api/finance/debtors?${p.toString()}`;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function apply({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setRows(data.rows || []);
      setCount(data.count || 0);
      setTotalDebt(data.totalDebt || 0);
      setGroups(data.groups || []);
      setTeachers(data.teachers || []);
    }
    setLoading(false);
  }

  async function load(query = q, g = groupId, t = teacherId) {
    setLoading(true);
    apply(await fetchJson(url(query, g, t)));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(url('', '', '')).then((r) => {
      if (!ignore) apply(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function saveNote(v: FormValues) {
    if (!editing) return;
    const { ok, error } = await sendJson('/api/finance/debtors', 'PATCH', {
      studentId: editing.id,
      contactStatus: v.contactStatus,
      note: v.note,
    });
    if (!ok) return error;
    setRows((prev) =>
      prev.map((r) =>
        r.id === editing.id
          ? { ...r, contactStatus: v.contactStatus as ContactStatus, note: v.note || null }
          : r
      )
    );
    setEditing(null);
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <PageTitle
          icon={<AlertCircle />}
          tone="danger"
          title="Qarzdorlar"
          description={<>Balansi manfiy o&apos;quvchilar: balans = to&apos;lovlar − hisoblangan qarzdorliklar.</>}
        />
        {(canManage || canImport) && (
          <div className="flex flex-wrap items-start gap-2">
            {canImport && <OpeningDebtImport onDone={() => load()} />}
            {canManage && <RunChargesButton onDone={() => load()} />}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard
          label="Qarzdorlar soni"
          value={<>{count} ta</>}
          icon={<Users />}
          tone="danger"
          colorValue
        />
        <StatCard
          label="Jami qarz"
          value={<>{fmt(totalDebt)} so&apos;m</>}
          icon={<Wallet />}
          tone="danger"
          colorValue
        />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
        className="flex flex-col md:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ism, ID yoki telefon bo'yicha qidirish..."
            aria-label="Qarzdorlarni qidirish"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <select
          value={groupId}
          onChange={(e) => {
            setGroupId(e.target.value);
            load(q, e.target.value, teacherId);
          }}
          aria-label="Guruh bo'yicha filtr"
          className="px-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        >
          <option value="">Barcha guruhlar</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
              {g.isActive === false ? ' (arxiv)' : ''}
            </option>
          ))}
        </select>
        <select
          value={teacherId}
          onChange={(e) => {
            setTeacherId(e.target.value);
            load(q, groupId, e.target.value);
          }}
          aria-label="O'qituvchi bo'yicha filtr"
          className="px-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        >
          <option value="">Barcha o&apos;qituvchilar</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold cursor-pointer"
        >
          Qidirish
        </button>
      </form>

      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState compact title={<>Qarzdor o&apos;quvchilar yo&apos;q.</>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden sm:table-cell">Telefon</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Guruhlar</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Qarz</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden lg:table-cell">Oxirgi to&apos;lov</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Holat</th>
                  <th scope="col" className="px-5 py-3 font-semibold hidden lg:table-cell">Izoh</th>
                  {canManage && (
                    <th scope="col" className="px-3 py-3">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {rows.map((r) => (
                  <tr key={r.id} className={r.isActive ? '' : 'opacity-60'}>
                    <td className="px-5 py-3 font-medium text-fg">
                      <Link href={`/dashboard/students/${r.id}?tab=payments`} className="hover:text-primary-ink hover:underline">
                        {r.fullName}
                      </Link>
                      {r.studentCode && (
                        <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-surface-2 text-[11px] font-mono font-semibold text-fg-2 align-middle">
                          {r.studentCode}
                        </span>
                      )}
                      <div className="sm:hidden text-xs text-muted">{r.phone || '—'}</div>
                    </td>
                    <td className="px-5 py-3 text-fg-2 hidden sm:table-cell whitespace-nowrap">
                      {r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : '—'}
                    </td>
                    <td className="px-5 py-3 text-fg-2 hidden md:table-cell">
                      {r.groups.length === 0
                        ? '—'
                        : r.groups.map((g) => (
                            <div key={g.id} className="text-xs">
                              {g.name} <span className="text-muted">({g.teacher})</span>
                            </div>
                          ))}
                    </td>
                    <td className="px-5 py-3 font-bold text-danger-ink whitespace-nowrap">
                      -{fmt(r.debt)} so&apos;m
                      {r.openingDebt > 0 && (
                        <span className="block text-[11px] font-medium text-muted">
                          shundan eski qarz: {fmt(r.openingDebt)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted hidden lg:table-cell whitespace-nowrap">
                      {r.lastPaymentAt ? new Date(r.lastPaymentAt).toLocaleDateString('ru-RU') : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${STATUS_CLS[r.contactStatus]}`}
                      >
                        {CONTACT_STATUS_LABELS[r.contactStatus]}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-muted text-xs hidden lg:table-cell max-w-xs">
                      {r.note || '—'}
                    </td>
                    {canManage && (
                      <td className="px-3 py-1.5">
                        <RowActions onEdit={() => setEditing(r)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FormModal
        open={!!editing}
        title={`Bog'lanish: ${editing?.fullName ?? ''}`}
        onClose={() => setEditing(null)}
        onSubmit={saveNote}
        initial={{ contactStatus: editing?.contactStatus || 'NONE', note: editing?.note || '' }}
        fields={[
          {
            name: 'contactStatus',
            label: "Bog'lanish holati",
            type: 'select',
            full: true,
            options: CONTACT_STATUSES.map((s) => ({ value: s, label: CONTACT_STATUS_LABELS[s] })),
          },
          { name: 'note', label: 'Izoh', type: 'textarea', placeholder: "Masalan: 20-sanagacha to'laydi" },
        ]}
      />
    </div>
  );
}
