'use client';

import { useEffect, useState } from 'react';
import { Building2, Loader2, MapPin, Phone, Plus, Users } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions from '@/components/ui/RowActions';
import { PageTitle } from '@/components/ui/PageHeader';

interface BranchRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isMain: boolean;
  _count: { users: number; groups: number; rooms: number };
}

export default function BranchesManager() {
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [editing, setEditing] = useState<BranchRow | null>(null);
  const [removing, setRemoving] = useState<BranchRow | null>(null);

  async function saveEdit(values: FormValues) {
    if (!editing) return;
    const { ok, data, error } = await sendJson<{ branch: BranchRow }>('/api/branches', 'PATCH', {
      id: editing.id,
      ...values,
    });
    if (!ok) return error;
    setBranches((prev) => prev.map((b) => (b.id === data.branch.id ? data.branch : b)));
    setEditing(null);
  }

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(`/api/branches?id=${removing.id}`, 'DELETE');
    if (!ok) return error;
    setBranches((prev) => prev.filter((b) => b.id !== removing.id));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ branches?: BranchRow[] }>('/api/branches').then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setBranches(data.branches || []);
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, address }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Xatolik yuz berdi');
        setSubmitting(false);
        return;
      }
      setBranches((prev) => [...prev, data.branch]);
      setName('');
      setPhone('');
      setAddress('');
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
        <PageTitle
          icon={<Building2 />}
          title="Filiallar"
          description="Markazingizning barcha filiallari va ularning statistikasi."
        />

        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Yangi filial
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-fg">Yangi filial qo&apos;shish</h2>
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Filial nomi *
              </label>
              <input aria-label="Filial nomi"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Chilonzor filiali"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Telefon raqam
              </label>
              <input aria-label="Telefon raqam"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+998901234567"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Manzil
              </label>
              <input aria-label="Manzil"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Bunyodkor ko'chasi, 12"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-border text-sm font-medium text-fg-2 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="h-36 rounded-2xl skeleton-shimmer" />
          <div className="h-36 rounded-2xl skeleton-shimmer" />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {branches.map((b) => (
            <div
              key={b.id}
              className="bg-surface p-5 rounded-2xl border border-border shadow-sm hover:shadow-md transition"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 pt-1.5">
                  <h3 className="font-bold text-fg truncate">{b.name}</h3>
                  {b.isMain && (
                    <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary-soft text-primary-ink">
                      Asosiy
                    </span>
                  )}
                </div>
                <div className="-mr-2 -mt-1">
                  <RowActions
                    onEdit={() => setEditing(b)}
                    onDelete={b.isMain ? undefined : () => setRemoving(b)}
                  />
                </div>
              </div>
              <div className="mt-3 space-y-1.5 text-xs text-muted">
                <p className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5" />
                  {b.phone || 'Telefon kiritilmagan'}
                </p>
                <p className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {b.address || 'Manzil kiritilmagan'}
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-border-subtle flex items-center gap-4 text-xs font-medium text-fg-2">
                <span className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-primary-ink" />
                  {b._count.users} ta a&apos;zo
                </span>
                <span>{b._count.groups} ta guruh</span>
                <span>{b._count.rooms} ta xona</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <FormModal
        open={!!editing}
        title="Filialni tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={{
          name: editing?.name || '',
          phone: editing?.phone || '',
          address: editing?.address || '',
        }}
        fields={[
          { name: 'name', label: 'Filial nomi', required: true, full: true },
          { name: 'phone', label: 'Telefon', type: 'tel' },
          { name: 'address', label: 'Manzil' },
        ]}
      />
      <ConfirmDialog
        open={!!removing}
        title="Filialni o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          <>
            <b className="text-fg">{removing?.name}</b> filiali o&apos;chiriladi. Unga
            biriktirilgan xodimlar filialsiz qoladi.
          </>
        }
      />
    </div>
  );
}
