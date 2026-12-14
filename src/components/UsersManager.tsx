'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Role } from '@prisma/client';
import {
  Loader2,
  Plus,
  Search,
  UserCheck,
  UserPlus,
  UserX,
  Users as UsersIcon,
} from 'lucide-react';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import { sendJson } from '@/lib/fetch-json';
import { uz } from '@/i18n/uz';
import { fetchJson } from '@/lib/fetch-json';
import ExcelTools from '@/components/ExcelTools';

interface UserRow {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: Role;
  isActive: boolean;
  branch: { id: string; name: string } | null;
  birthDate?: string | null;
  customRoleId?: string | null;
  customRole?: { id: string; name: string; archivedAt?: string | null } | null;
}

interface BranchOption {
  id: string;
  name: string;
  isMain: boolean;
}

const CUSTOM_ROLE_BASES: Role[] = ['MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'];

export default function UsersManager({
  creatableRoles,
  editableRoles,
  customRoles = null,
  currentUserId,
}: {
  creatableRoles: Role[];
  /** Tahrirlash mumkin bo'lgan rollar (bo'lmasa creatableRoles) */
  editableRoles?: Role[];
  /** Faqat admin uchun: biriktiriladigan maxsus rollar */
  customRoles?: { id: string; name: string }[] | null;
  currentUserId: string;
}) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(creatableRoles[0] || 'STUDENT');
  const [branchId, setBranchId] = useState('');

  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [toggling, setToggling] = useState<UserRow | null>(null);

  const canManage = (u: UserRow) =>
    u.id === currentUserId || (editableRoles ?? creatableRoles).includes(u.role);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && !u.isActive) return false;
      if (statusFilter === 'INACTIVE' && u.isActive) return false;
      if (!q) return true;
      return [u.fullName, u.phone, u.email]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [users, query, roleFilter, statusFilter]);

  const presentRoles = useMemo(
    () => Array.from(new Set(users.map((u) => u.role))),
    [users]
  );

  function replaceUser(updated: UserRow) {
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
  }

  async function saveEdit(values: FormValues) {
    if (!editing) return;
    const payload: Record<string, unknown> = {
      id: editing.id,
      fullName: values.fullName,
      phone: values.phone || null,
      email: values.email || null,
      branchId: values.branchId || null,
      birthDate: values.birthDate || null,
    };
    if (values.role && values.role !== editing.role) payload.role = values.role;
    if (customRoles && values.customRoleId !== (editing.customRoleId || '')) {
      payload.customRoleId = values.customRoleId || null;
    }
    if (values.password) payload.password = values.password;
    const { ok, data, error } = await sendJson<{ user: UserRow }>('/api/users', 'PATCH', payload);
    if (!ok) return error;
    replaceUser(data.user);
    setEditing(null);
  }

  async function toggleActive() {
    if (!toggling) return;
    const { ok, data, error } = await sendJson<{ user: UserRow }>('/api/users', 'PATCH', {
      id: toggling.id,
      isActive: !toggling.isActive,
    });
    if (!ok) return error;
    replaceUser(data.user);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ users?: UserRow[]; branches?: BranchOption[] }>('/api/users').then(
      ({ ok, data }) => {
        if (ignore) return;
        if (ok) {
          setUsers(data.users || []);
          setBranches(data.branches || []);
          const first = data.branches?.[0]?.id;
          if (first) setBranchId((prev) => prev || first);
        }
        setLoading(false);
      },
    );
    return () => {
      ignore = true;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone: phone || null,
          email: email || null,
          password,
          role,
          branchId: branchId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Foydalanuvchi qo'shishda xatolik");
        setSubmitting(false);
        return;
      }

      setUsers((prev) => [data.user, ...prev]);
      setFullName('');
      setPhone('');
      setEmail('');
      setPassword('');
      setShowForm(false);
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <UsersIcon className="w-6 h-6 text-blue-600" />
            {uz.nav.users}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Markazingizdagi barcha xodimlar, o&apos;qituvchilar, o&apos;quvchilar va ota-onalar.
          </p>
        </div>

        {creatableRoles.length > 0 && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi foydalanuvchi
          </button>
        )}
      </div>

      <ExcelTools
        exports={[
          { label: "O'quvchilar (.xlsx)", href: '/api/excel/export?type=students' },
          { label: "O'qituvchilar (.xlsx)", href: '/api/excel/export?type=teachers' },
          { label: 'Ota-onalar (.xlsx)', href: '/api/excel/export?type=parents' },
        ]}
        imports={[
          ...(creatableRoles.includes('STUDENT')
            ? [
                {
                  value: 'students' as const,
                  label: "O'quvchilar",
                  templateHref: '/api/excel/export?type=template&target=students',
                },
              ]
            : []),
          ...(creatableRoles.includes('TEACHER')
            ? [
                {
                  value: 'teachers' as const,
                  label: "O'qituvchilar",
                  templateHref: '/api/excel/export?type=template&target=teachers',
                },
              ]
            : []),
          ...(creatableRoles.includes('PARENT')
            ? [
                {
                  value: 'parents' as const,
                  label: 'Ota-onalar',
                  templateHref: '/api/excel/export?type=template&target=parents',
                },
              ]
            : []),
        ]}
        onImported={() => {
          fetchJson<{ users?: UserRow[] }>('/api/users').then(({ ok, data }) => {
            if (ok) setUsers(data.users || []);
          });
        }}
      />

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-600" />
            Markazga yangi a&apos;zo qo&apos;shish
          </h2>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Ism va familiya *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Karimov Sardor"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Telefon raqam
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+998901234567"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Email (ixtiyoriy)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@markaz.uz"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Rol *
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 bg-white"
              >
                {creatableRoles.map((r) => (
                  <option key={r} value={r}>
                    {uz.roles[r]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Filial
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 bg-white"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Parol *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kamida 6 ta belgi"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ism, telefon yoki email bo'yicha qidirish..."
            aria-label="Foydalanuvchilarni qidirish"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)}
          aria-label="Rol bo'yicha filtr"
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-500"
        >
          <option value="ALL">Barcha rollar</option>
          {presentRoles.map((r) => (
            <option key={r} value={r}>
              {uz.roles[r]}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
          aria-label="Holat bo'yicha filtr"
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-500"
        >
          <option value="ALL">Barcha holatlar</option>
          <option value="ACTIVE">Faol</option>
          <option value="INACTIVE">Faol emas</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {users.length === 0
              ? "Hozircha foydalanuvchilar yo'q."
              : "Qidiruv bo'yicha hech narsa topilmadi."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Ism familiya</th>
                  <th className="px-5 py-3.5 font-semibold">Rol</th>
                  <th className="px-5 py-3.5 font-semibold hidden sm:table-cell">Telefon / Email</th>
                  <th className="px-5 py-3.5 font-semibold hidden md:table-cell">Filial</th>
                  <th className="px-5 py-3.5 font-semibold">Holat</th>
                  <th className="px-3 py-3.5 font-semibold text-right relative">
                    <span className="sr-only">Amallar</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => (
                  <tr
                    key={u.id}
                    className={`hover:bg-slate-50/70 transition ${u.isActive ? '' : 'opacity-60'}`}
                  >
                    <td className="px-5 py-3.5 font-medium text-slate-900">
                      {u.role === 'STUDENT' ? (
                        <Link href={`/dashboard/users/${u.id}`} className="hover:text-blue-600 hover:underline">
                          {u.fullName}
                        </Link>
                      ) : (
                        u.fullName
                      )}
                      {u.id === currentUserId && (
                        <span className="ml-1.5 text-[11px] font-normal text-slate-400">(siz)</span>
                      )}
                      <div className="sm:hidden text-xs font-normal text-slate-500 mt-0.5">
                        {u.phone || u.email || '—'}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 whitespace-nowrap">
                        {uz.roles[u.role]}
                        {u.customRole && !u.customRole.archivedAt && ` · ${u.customRole.name}`}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 hidden sm:table-cell">
                      {u.phone || u.email || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500 hidden md:table-cell">
                      {u.branch?.name || '—'}
                    </td>
                    <td className="px-5 py-3.5">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Faol
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          Faol emas
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {canManage(u) && (
                        <RowActions onEdit={() => setEditing(u)}>
                          {u.id !== currentUserId &&
                            (u.isActive ? (
                              <IconButton
                                label="Faolsizlantirish"
                                tone="danger"
                                onClick={() => setToggling(u)}
                              >
                                <UserX className="w-4 h-4" />
                              </IconButton>
                            ) : (
                              <IconButton
                                label="Faollashtirish"
                                tone="success"
                                onClick={() => setToggling(u)}
                              >
                                <UserCheck className="w-4 h-4" />
                              </IconButton>
                            ))}
                        </RowActions>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
              {filtered.length} / {users.length} ta foydalanuvchi
            </div>
          </div>
        )}
      </div>

      <FormModal
        open={!!editing}
        title="Foydalanuvchini tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={{
          fullName: editing?.fullName || '',
          phone: editing?.phone || '',
          email: editing?.email || '',
          role: editing?.role || '',
          branchId: editing?.branch?.id || '',
          password: '',
          birthDate: editing?.birthDate || '',
          customRoleId: editing?.customRoleId || '',
        }}
        fields={[
          { name: 'fullName', label: 'Ism va familiya', required: true, full: true },
          { name: 'phone', label: 'Telefon raqam', type: 'tel', placeholder: '+998901234567' },
          { name: 'email', label: 'Email', type: 'email', placeholder: 'user@markaz.uz' },
          ...(editing && editing.id !== currentUserId
            ? [
                {
                  name: 'role',
                  label: 'Rol',
                  type: 'select' as const,
                  options: Array.from(new Set([editing.role, ...creatableRoles])).map((r) => ({
                    value: r,
                    label: uz.roles[r],
                  })),
                },
              ]
            : []),
          ...(customRoles && editing && editing.id !== currentUserId
            ? [
                {
                  name: 'customRoleId',
                  label: 'Maxsus rol (huquqlar)',
                  type: 'select' as const,
                  showIf: (v: FormValues) => CUSTOM_ROLE_BASES.includes((v.role || editing.role) as Role),
                  hint: "Bo'sh = asosiy rol huquqlari. Rollar: Sozlamalar → Rollar.",
                  options: [
                    { value: '', label: '— Asosiy rol huquqlari —' },
                    ...customRoles.map((c) => ({ value: c.id, label: c.name })),
                  ],
                },
              ]
            : []),
          {
            name: 'branchId',
            label: 'Filial',
            type: 'select',
            options: [
              { value: '', label: '— Tanlanmagan —' },
              ...branches.map((b) => ({ value: b.id, label: b.name })),
            ],
          },
          {
            name: 'birthDate',
            label: "Tug'ilgan sana",
            type: 'date',
            hint: "Ixtiyoriy. Tug'ilgan kun tabrigi (Xabarlar → Avtomatik) uchun.",
          },
          {
            name: 'password',
            label: 'Yangi parol',
            type: 'password',
            placeholder: "O'zgartirmaslik uchun bo'sh qoldiring",
            hint: 'Kamida 6 ta belgi. Foydalanuvchi parolni unutganda shu yerdan tiklanadi.',
            full: true,
          },
        ]}
      />

      <ConfirmDialog
        open={!!toggling}
        title={toggling?.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}
        confirmLabel={toggling?.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}
        danger={!!toggling?.isActive}
        onClose={() => setToggling(null)}
        onConfirm={toggleActive}
        message={
          toggling?.isActive ? (
            <>
              <b className="text-slate-900">{toggling.fullName}</b> tizimga kira olmaydi va
              ro&apos;yxatlarda ko&apos;rinmaydi. Ma&apos;lumotlari (to&apos;lovlar, davomat)
              saqlanib qoladi va istalgan vaqtda qayta faollashtirish mumkin.
            </>
          ) : (
            <>
              <b className="text-slate-900">{toggling?.fullName}</b> qayta tizimga kira oladi.
            </>
          )
        }
      />
    </div>
  );
}
