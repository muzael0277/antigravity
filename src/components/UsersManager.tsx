'use client';

import { useEffect, useState } from 'react';
import type { Role } from '@prisma/client';
import { Loader2, Plus, UserPlus, Users as UsersIcon } from 'lucide-react';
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
}

interface BranchOption {
  id: string;
  name: string;
  isMain: boolean;
}

export default function UsersManager({
  creatableRoles,
}: {
  creatableRoles: Role[];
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

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Ism familiya</th>
                  <th className="px-5 py-3.5 font-semibold">Rol</th>
                  <th className="px-5 py-3.5 font-semibold">Telefon / Email</th>
                  <th className="px-5 py-3.5 font-semibold">Filial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 transition">
                    <td className="px-5 py-3.5 font-medium text-slate-900">
                      {u.fullName}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700">
                        {uz.roles[u.role]}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {u.phone || u.email || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500">
                      {u.branch?.name || 'Asosiy filial'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
