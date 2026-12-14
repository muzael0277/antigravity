'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Search, Users, Wallet } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import RowActions from '@/components/ui/RowActions';
import RunChargesButton from '@/components/RunChargesButton';
import { CONTACT_STATUSES, CONTACT_STATUS_LABELS, type ContactStatus } from '@/lib/billing';

interface DebtorRow {
  id: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  groups: { id: string; name: string; teacher: string }[];
  debt: number;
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
  NONE: 'bg-slate-100 text-slate-600',
  CALLED: 'bg-blue-50 text-blue-700',
  PROMISED: 'bg-emerald-50 text-emerald-700',
  NO_ANSWER: 'bg-amber-50 text-amber-700',
  REFUSED: 'bg-rose-50 text-rose-700',
};

const fmt = (n: number) => n.toLocaleString('ru-RU');

export default function DebtorsManager({ canManage }: { canManage: boolean }) {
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
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <AlertCircle className="w-6 h-6 text-rose-600" />
            Qarzdorlar
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Balansi manfiy o&apos;quvchilar: balans = to&apos;lovlar − hisoblangan qarzdorliklar.
          </p>
        </div>
        {canManage && <RunChargesButton onDone={() => load()} />}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <Users className="w-4 h-4 text-rose-600" />
            Qarzdorlar soni
          </p>
          <p className="text-lg sm:text-2xl font-bold text-rose-600 mt-2">{count} ta</p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <Wallet className="w-4 h-4 text-rose-600" />
            Jami qarz
          </p>
          <p className="text-lg sm:text-2xl font-bold text-rose-600 mt-2 break-words">
            {fmt(totalDebt)} so&apos;m
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
        className="flex flex-col md:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ism yoki telefon bo'yicha qidirish..."
            aria-label="Qarzdorlarni qidirish"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={groupId}
          onChange={(e) => {
            setGroupId(e.target.value);
            load(q, e.target.value, teacherId);
          }}
          aria-label="Guruh bo'yicha filtr"
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none"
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
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none"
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
          className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
        >
          Qidirish
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Qarzdor o&apos;quvchilar yo&apos;q.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">O&apos;quvchi</th>
                  <th className="px-5 py-3 font-semibold hidden sm:table-cell">Telefon</th>
                  <th className="px-5 py-3 font-semibold hidden md:table-cell">Guruhlar</th>
                  <th className="px-5 py-3 font-semibold">Qarz</th>
                  <th className="px-5 py-3 font-semibold hidden lg:table-cell">Oxirgi to&apos;lov</th>
                  <th className="px-5 py-3 font-semibold">Holat</th>
                  <th className="px-5 py-3 font-semibold hidden lg:table-cell">Izoh</th>
                  {canManage && (
                    <th className="px-3 py-3">
                      <span className="sr-only">Amallar</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className={r.isActive ? '' : 'opacity-60'}>
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <Link href={`/dashboard/users/${r.id}`} className="hover:text-blue-600 hover:underline">
                        {r.fullName}
                      </Link>
                      <div className="sm:hidden text-xs text-slate-500">{r.phone || '—'}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-600 hidden sm:table-cell whitespace-nowrap">
                      {r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600 hidden md:table-cell">
                      {r.groups.length === 0
                        ? '—'
                        : r.groups.map((g) => (
                            <div key={g.id} className="text-xs">
                              {g.name} <span className="text-slate-400">({g.teacher})</span>
                            </div>
                          ))}
                    </td>
                    <td className="px-5 py-3 font-bold text-rose-600 whitespace-nowrap">
                      -{fmt(r.debt)} so&apos;m
                    </td>
                    <td className="px-5 py-3 text-slate-500 hidden lg:table-cell whitespace-nowrap">
                      {r.lastPaymentAt ? new Date(r.lastPaymentAt).toLocaleDateString('ru-RU') : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${STATUS_CLS[r.contactStatus]}`}
                      >
                        {CONTACT_STATUS_LABELS[r.contactStatus]}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-500 text-xs hidden lg:table-cell max-w-xs">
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
