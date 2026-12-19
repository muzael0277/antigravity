'use client';

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';

interface Holiday {
  id: string;
  date: string;
  name: string;
  branchId: string | null;
}

/** Bayram va dam olish kunlari: shu kunlarda darslar o'tmaydi (butun markaz yoki bitta filial). */
export default function HolidaysDialog({
  open,
  branches,
  canManage,
  onClose,
  onChanged,
}: {
  open: boolean;
  branches: { id: string; name: string }[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Modal open={open} title="Bayram va dam olish kunlari" onClose={onClose}>
      {open && <Body branches={branches} canManage={canManage} onChanged={onChanged} />}
    </Modal>
  );
}

function Body({
  branches,
  canManage,
  onChanged,
}: {
  branches: { id: string; name: string }[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const [items, setItems] = useState<Holiday[] | null>(null);
  const [error, setError] = useState('');
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ holidays?: Holiday[]; error?: string }>('/api/holidays').then((r) => {
      if (ignore) return;
      if (r.ok) setItems(r.data.holidays ?? []);
      else setError(r.data.error || "Ro'yxatni yuklab bo'lmadi");
    });
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  async function add() {
    setError('');
    setBusy(true);
    const r = await sendJson('/api/holidays', 'POST', { date, name, branchId: branchId || null });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setDate('');
    setName('');
    setReloadKey((k) => k + 1);
    onChanged();
  }

  async function remove(id: string) {
    setError('');
    const r = await sendJson(`/api/holidays?id=${id}`, 'DELETE');
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setReloadKey((k) => k + 1);
    onChanged();
  }

  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? 'Filial') : 'Butun markaz');

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}
      {items === null ? (
        <p className="text-sm text-muted">Yuklanmoqda…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">Yaqin kunlarda bayram belgilanmagan.</p>
      ) : (
        <ul className="space-y-1.5 max-h-64 overflow-y-auto">
          {items.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-fg truncate">{h.name}</p>
                <p className="text-xs text-muted">
                  {h.date} • {branchName(h.branchId)}
                </p>
              </div>
              {canManage && (
                <Button size="icon" variant="ghost" aria-label={`${h.name} — olib tashlash`} onClick={() => remove(h.id)}>
                  <Trash2 className="w-4 h-4 text-danger-ink" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <div className="space-y-3 border-t border-border-subtle pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Sana" required>
              {(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="Qaysi filial uchun">
              {(id) => (
                <Select id={id} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Butun markaz</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Nomi" required>
            {(id) => <Input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Navro'z" />}
          </Field>
          <Button onClick={add} loading={busy} disabled={!date || name.trim().length < 2}>
            Bayram qo&apos;shish
          </Button>
        </div>
      )}
    </div>
  );
}
