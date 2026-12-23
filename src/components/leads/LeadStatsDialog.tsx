'use client';

import { useEffect, useState } from 'react';
import { fetchJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';

interface Row { name: string; total: number; enrolled: number; conversion: number }
interface Stats {
  total: number;
  enrolled: number;
  lost: number;
  conversion: number;
  funnel: { id: string; name: string; count: number }[];
  bySource: Row[];
  byCampaign: Row[];
  byUtmSource: Row[];
  lostReasons: { name: string; count: number }[];
}

function Table({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-bold text-fg">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-muted">Ma&apos;lumot yo&apos;q</p>
      ) : (
        <div className="relative overflow-x-auto relative">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 pr-3 font-medium">Nomi</th>
                <th className="py-1 pr-3 font-medium">Lidlar</th>
                <th className="py-1 pr-3 font-medium">O&apos;quvchi</th>
                <th className="py-1 font-medium">Konversiya</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className="border-t border-border">
                  <td className="py-1 pr-3">{r.name}</td>
                  <td className="py-1 pr-3">{r.total}</td>
                  <td className="py-1 pr-3">{r.enrolled}</td>
                  <td className="py-1">{r.conversion}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Marketing atributsiyasi: manba, UTM kampaniya, voronka va rad etish sabablari */
export default function LeadStatsDialog({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let ignore = false;
    fetchJson<Stats>('/api/leads/stats').then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setS(data);
      else setError("Hisobotni yuklab bo'lmadi");
    });
    return () => {
      ignore = true;
    };
  }, []);
  return (
    <Modal open title="Marketing hisoboti" onClose={onClose} size="lg">
      {error ? (
        <p role="alert" className="text-sm text-danger-ink">{error}</p>
      ) : !s ? (
        <div className="h-40 rounded-xl skeleton-shimmer" />
      ) : (
        <div className="space-y-5">
          <p className="text-sm text-fg-2">
            Jami {s.total} ta lid, {s.enrolled} tasi o&apos;quvchi bo&apos;ldi (konversiya {s.conversion}%), {s.lost} tasi rad etildi.
          </p>
          <section className="space-y-1">
            <h3 className="text-sm font-bold text-fg">Voronka</h3>
            <ul className="flex flex-wrap gap-2 text-xs">
              {s.funnel.map((f) => (
                <li key={f.id} className="px-3 py-1.5 rounded-full bg-surface-3 text-fg-2">{f.name}: <b>{f.count}</b></li>
              ))}
            </ul>
          </section>
          <Table title="Manbalar bo'yicha" rows={s.bySource} />
          <Table title="Kampaniyalar (utm_campaign)" rows={s.byCampaign} />
          <Table title="UTM manba (utm_source)" rows={s.byUtmSource} />
          <section className="space-y-1">
            <h3 className="text-sm font-bold text-fg">Rad etish sabablari</h3>
            {s.lostReasons.length === 0 ? <p className="text-xs text-muted">Ma&apos;lumot yo&apos;q</p> : (
              <ul className="text-sm space-y-0.5">{s.lostReasons.map((r) => <li key={r.name}>{r.name}: <b>{r.count}</b></li>)}</ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
