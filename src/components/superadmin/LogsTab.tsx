'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { Card } from '@/components/ui/Card';
import { dateTime, type PlatformLogRow } from './types';

/** Superadmin amallari tarixi (bloklash, o'chirish, tarif, to'lov tasdig'i, kirishlar) */
export default function LogsTab() {
  const [logs, setLogs] = useState<PlatformLogRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson<{ logs: PlatformLogRow[]; error?: string }>('/api/platform/logs').then(({ ok, data }) => {
      if (!ok) return setError(data.error || "Tarixni olib bo'lmadi");
      setLogs(data.logs);
    });
  }, []);
  if (error) return <p role="alert" className="text-danger-ink text-sm">{error}</p>;
  if (!logs)
    return (
      <div className="flex items-center gap-2 text-muted text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
      </div>
    );
  return (
    <Card>
      {logs.length === 0 ? (
        <p className="text-sm text-muted">Hali amal yo&apos;q.</p>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {logs.map((l) => (
            <li key={l.id} className="py-2 text-sm flex flex-wrap gap-x-3 gap-y-1">
              <span className="text-muted tabular-nums">{dateTime(l.createdAt)}</span>
              <span className="text-fg">{l.centerName ? <b>{l.centerName}: </b> : null}{l.summary}</span>
              <span className="text-xs text-muted ml-auto">{l.actorName}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
