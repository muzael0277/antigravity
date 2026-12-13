'use client';

import { useEffect, useRef, useState } from 'react';
import type { Role } from '@prisma/client';
import {
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  ScrollText,
  Users,
} from 'lucide-react';
import { uz } from '@/i18n/uz';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions from '@/components/ui/RowActions';
import FormModal, { type FormValues } from '@/components/ui/FormModal';

interface OrderRow {
  id: string;
  title: string;
  body: string;
  targetRole: Role | null;
  targetUser: { id: string; fullName: string; role: Role } | null;
  createdBy: { id: string; fullName: string; role: Role };
  attachmentName: string | null;
  attachmentSize: number | null;
  createdAt: string;
  isAcknowledged: boolean;
  acks: { user: { id: string; fullName: string; role: Role } }[];
}

interface StaffOption {
  id: string;
  fullName: string;
  role: Role;
}

export default function OrdersManager({ canManage }: { canManage: boolean }) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [removing, setRemoving] = useState<OrderRow | null>(null);

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(`/api/orders?id=${removing.id}`, 'DELETE');
    if (!ok) return error;
    setOrders((prev) => prev.filter((o) => o.id !== removing.id));
  }
  const [editing, setEditing] = useState<OrderRow | null>(null);

  async function saveEdit(v: FormValues) {
    if (!editing) return;
    const { ok, data, error } = await sendJson<{ order?: OrderRow }>('/api/orders', 'PATCH', {
      action: 'edit',
      orderId: editing.id,
      title: v.title,
      body: v.body,
      targetRole: v.targetType === 'ROLE' ? v.targetRole : null,
      targetUserId: v.targetType === 'USER' ? v.targetUserId : null,
    });
    if (!ok) return error;
    const target = v.targetType === 'USER' ? staff.find((s) => s.id === v.targetUserId) : null;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === editing.id
          ? {
              ...o,
              title: data?.order?.title ?? v.title,
              body: data?.order?.body ?? v.body,
              targetRole: v.targetType === 'ROLE' ? (v.targetRole as Role) : null,
              targetUser: target ? { id: target.id, fullName: target.fullName, role: target.role } : null,
            }
          : o
      )
    );
    setEditing(null);
  }
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetType, setTargetType] = useState<'ALL' | 'ROLE' | 'USER'>('ALL');
  const [targetRole, setTargetRole] = useState<Role>('TEACHER');
  const [targetUserId, setTargetUserId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function reloadOrders() {
    const { ok, data } = await fetchJson<{
      orders?: OrderRow[];
      staff?: StaffOption[];
    }>('/api/orders');
    if (ok) {
      setOrders(data.orders || []);
      setStaff(data.staff || []);
      if (data.staff?.[0]?.id) {
        setTargetUserId((prev) => prev || data.staff![0].id);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ orders?: OrderRow[]; staff?: StaffOption[] }>('/api/orders').then(
      ({ ok, data }) => {
        if (ignore) return;
        if (ok) {
          setOrders(data.orders || []);
          setStaff(data.staff || []);
          const first = data.staff?.[0]?.id;
          if (first) setTargetUserId((prev) => prev || first);
        }
        setLoading(false);
      }
    );
    return () => {
      ignore = true;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const file = fileRef.current?.files?.[0];
    if (file && file.size > 5 * 1024 * 1024) {
      setError('Fayl hajmi 5 MB dan oshmasligi kerak');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('title', title);
      fd.append('body', body);
      if (targetType === 'ROLE') fd.append('targetRole', targetRole);
      if (targetType === 'USER' && targetUserId)
        fd.append('targetUserId', targetUserId);
      if (file) fd.append('file', file);

      const res = await fetch('/api/orders', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Xatolik yuz berdi');
        return;
      }
      setTitle('');
      setBody('');
      if (fileRef.current) fileRef.current.value = '';
      setShowForm(false);
      await reloadOrders();
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAck(orderId: string) {
    const res = await fetch('/api/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    if (res.ok) {
      await reloadOrders();
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <ScrollText className="w-6 h-6 text-blue-600" />
            Direktor buyruqlari
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Markaz rahbariyati tomonidan yuborilgan rasmiy buyruq va topshiriqlar.
          </p>
        </div>

        {canManage && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi buyruq
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="font-bold text-slate-900">Yangi direktor buyrug&apos;i</h2>
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Buyruq sarlavhasi *
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Masalan: Yig'ilish haqida 12-son buyruq"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Kimga yuboriladi?
                </label>
                <select
                  value={targetType}
                  onChange={(e) =>
                    setTargetType(e.target.value as 'ALL' | 'ROLE' | 'USER')
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="ALL">Barcha xodimlarga</option>
                  <option value="ROLE">Rol bo&apos;yicha</option>
                  <option value="USER">Aniq xodimga</option>
                </select>
              </div>

              {targetType === 'ROLE' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Rol
                  </label>
                  <select
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value as Role)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    {(['TEACHER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'MANAGER'] as Role[]).map(
                      (r) => (
                        <option key={r} value={r}>
                          {uz.roles[r]}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}

              {targetType === 'USER' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Xodim
                  </label>
                  <select
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Buyruq matni *
            </label>
            <textarea
              required
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Buyruq tafsilotlarini yozing..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <Paperclip className="w-4 h-4 text-slate-400" />
              <span>Fayl biriktirish (max 5 MB):</span>
              <input
                ref={fileRef}
                type="file"
                className="text-xs text-slate-500"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Buyruqni yuborish
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
          Hali buyruqlar chiqarilmagan.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <div
              key={o.id}
              className={`bg-white p-5 rounded-2xl border shadow-sm space-y-3 ${
                !o.isAcknowledged ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200/80'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-slate-900 text-base">{o.title}</h3>
                    {!o.isAcknowledged && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        Yangi
                      </span>
                    )}
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {o.targetUser
                        ? `Shaxsan: ${o.targetUser.fullName}`
                        : o.targetRole
                        ? `Rol: ${uz.roles[o.targetRole]}`
                        : 'Barcha xodimlarga'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {o.createdBy.fullName} &bull;{' '}
                    {new Date(o.createdAt).toLocaleString('ru-RU', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                {canManage && (
                  <RowActions onEdit={() => setEditing(o)} onDelete={() => setRemoving(o)} />
                )}

                {o.isAcknowledged ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                    Tanishildi
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAck(o.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 px-3.5 py-2 rounded-xl transition shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Tanishdim
                  </button>
                )}
                </div>
              </div>

              <p className="text-sm text-slate-700 whitespace-pre-line">{o.body}</p>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                {o.attachmentName ? (
                  <a
                    href={`/api/files/order/${o.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline bg-blue-50 px-3 py-1.5 rounded-lg"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {o.attachmentName}
                    {o.attachmentSize
                      ? ` (${Math.max(1, Math.round(o.attachmentSize / 1024))} KB)`
                      : ''}
                    <Download className="w-3.5 h-3.5 ml-1" />
                  </a>
                ) : (
                  <span />
                )}

                {canManage && (
                  <span className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    Tanishganlar: {o.acks.length} ta
                    {o.acks.length > 0 &&
                      ` (${o.acks.map((a) => a.user.fullName).join(', ')})`}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <FormModal
        open={!!editing}
        title="Buyruqni tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={{
          title: editing?.title || '',
          body: editing?.body || '',
          targetType: editing?.targetUser ? 'USER' : editing?.targetRole ? 'ROLE' : 'ALL',
          targetRole: editing?.targetRole || 'TEACHER',
          targetUserId: editing?.targetUser?.id || staff[0]?.id || '',
        }}
        fields={[
          { name: 'title', label: 'Sarlavha', required: true, full: true },
          { name: 'body', label: 'Matn', type: 'textarea', required: true },
          {
            name: 'targetType',
            label: 'Kimga',
            type: 'select',
            full: true,
            options: [
              { value: 'ALL', label: 'Barcha xodimlar' },
              { value: 'ROLE', label: "Rol bo'yicha" },
              { value: 'USER', label: 'Aniq xodimga' },
            ],
          },
          {
            name: 'targetRole',
            label: 'Rol',
            type: 'select',
            full: true,
            showIf: (v) => v.targetType === 'ROLE',
            options: (['TEACHER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'MANAGER'] as Role[]).map(
              (r) => ({ value: r, label: uz.roles[r] })
            ),
          },
          {
            name: 'targetUserId',
            label: 'Xodim',
            type: 'select',
            full: true,
            showIf: (v) => v.targetType === 'USER',
            options: staff.map((s) => ({ value: s.id, label: `${s.fullName} (${uz.roles[s.role]})` })),
          },
        ]}
      />

      <ConfirmDialog
        open={!!removing}
        title="Buyruqni o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          <>
            <b className="text-slate-900">{removing?.title}</b> buyrug&apos;i va uning biriktirma
            fayli o&apos;chiriladi. Xodimlar uni boshqa ko&apos;rmaydi.
          </>
        }
      />
    </div>
  );
}
