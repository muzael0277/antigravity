'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import SearchInput, { FilterBar } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Field';
import CenterDetail from './CenterDetail';
import { dateOnly, STATUS_LABEL, STATUS_TONE, type CenterRow } from './types';

type Filter = 'all' | 'inactive' | 'blocked' | 'delete';

/** Barcha markazlar: qidiruv, faol emaslar filtri, holat va boshqaruv */
export default function CentersTab() {
  const [centers, setCenters] = useState<CenterRow[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchJson<{ centers: CenterRow[]; error?: string }>('/api/platform/centers').then(({ ok, data }) => {
      if (!ok) return setError(data.error || "Markazlarni olib bo'lmadi");
      setError('');
      setCenters(data.centers);
    });
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    if (!centers) return [];
    const needle = q.trim().toLowerCase();
    return centers.filter((c) => {
      if (filter === 'inactive' && !(c.inactive && c.status === 'ACTIVE')) return false;
      if (filter === 'blocked' && c.status !== 'BLOCKED') return false;
      if (filter === 'delete' && c.status !== 'DELETE_PENDING' && c.status !== 'DELETE_READY') return false;
      if (!needle) return true;
      return [c.name, c.slug, c.phone, c.owner?.fullName, c.owner?.phone, c.owner?.email]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    });
  }, [centers, q, filter]);

  if (!centers) {
    return error ? (
      <p role="alert" className="text-danger-ink text-sm">{error}</p>
    ) : (
      <div className="flex items-center gap-2 text-muted text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
      </div>
    );
  }

  const counts = {
    all: centers.length,
    inactive: centers.filter((c) => c.inactive && c.status === 'ACTIVE').length,
    blocked: centers.filter((c) => c.status === 'BLOCKED').length,
    delete: centers.filter((c) => c.status === 'DELETE_PENDING' || c.status === 'DELETE_READY').length,
  };
  const open = centers.find((c) => c.id === openId) || null;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-danger-ink text-sm">{error}</p>}
      <FilterBar>
        <SearchInput
          label="Markaz qidirish"
          placeholder="Markaz, egasi, telefon…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="sm:w-72"
        />
        <Select aria-label="Filtr" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="sm:w-64">
          <option value="all">Hammasi ({counts.all})</option>
          <option value="inactive">30+ kun faol emas ({counts.inactive})</option>
          <option value="blocked">Bloklangan ({counts.blocked})</option>
          <option value="delete">O&apos;chirishga qo&apos;yilgan ({counts.delete})</option>
        </Select>
      </FilterBar>

      <Card padded={false} className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted border-b border-border-subtle">
            <tr>
              <th className="px-4 py-2 font-medium">Markaz</th>
              <th className="px-4 py-2 font-medium">Egasi</th>
              <th className="px-4 py-2 font-medium">Foydalanuvchilar</th>
              <th className="px-4 py-2 font-medium">Oxirgi faollik</th>
              <th className="px-4 py-2 font-medium">Tarif</th>
              <th className="px-4 py-2 font-medium">Holat</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {shown.map((c) => (
              <tr key={c.id} className="align-top">
                <td className="px-4 py-2.5">
                  <div className="font-semibold text-fg flex items-center gap-1.5">
                    {c.name}
                    {c.protected && <ShieldCheck className="w-4 h-4 text-success-ink" aria-label="Sizning markazingiz" />}
                  </div>
                  <div className="text-xs text-muted">{c.slug} · ochilgan {dateOnly(c.createdAt)}</div>
                </td>
                <td className="px-4 py-2.5 text-fg-2">
                  {c.owner ? (
                    <>
                      <div>{c.owner.fullName}</div>
                      <div className="text-xs text-muted">{c.owner.phone || c.owner.email || '—'}</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-4 py-2.5 text-fg-2 tabular-nums">
                  {c.users}
                  <div className="text-xs text-muted">
                    {c.staff} xodim · {c.students} o&apos;quvchi
                  </div>
                </td>
                <td className="px-4 py-2.5 text-fg-2">
                  {dateOnly(c.lastActive)}
                  <div className={c.inactive ? 'text-xs text-warning-ink' : 'text-xs text-muted'}>
                    {c.inactiveDays} kun oldin
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={c.planKey === 'FREE' ? 'neutral' : 'primary'}>{c.plan}</Badge>
                  {c.planUntil && <div className="text-xs text-muted mt-1">{dateOnly(c.planUntil)} gacha</div>}
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                  {c.deleteAfter && <div className="text-xs text-muted mt-1">{dateOnly(c.deleteAfter)} dan keyin</div>}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Button size="sm" variant="secondary" onClick={() => setOpenId(c.id)}>
                    Boshqarish
                  </Button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-muted">
                  Markaz topilmadi
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {open && <CenterDetail center={open} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
