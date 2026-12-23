'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { PageTitle } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { inputClass } from '@/components/ui/Field';
import { printHtml } from '@/lib/print-html';
import { formatCell, type ColType } from '@/lib/report-core';

interface MetaReport {
  key: string;
  label: string;
  group: string;
  groupLabel: string;
  description: string;
  filters: string[];
}
interface Opt {
  id: string;
  name: string;
}
interface Meta {
  reports: MetaReport[];
  branches: Opt[];
  courses: Opt[];
  groups: (Opt & { courseId: string; teacherId: string; branchId: string })[];
  teachers: { id: string; fullName: string }[];
  managers: { id: string; fullName: string }[];
  presets: { key: string; label: string }[];
  canExport: boolean;
}
interface Col {
  key: string;
  label: string;
  type: ColType;
}
interface Result {
  report: { key: string; label: string; description: string; filters: string[] };
  range: { from: string; to: string } | null;
  columns: Col[];
  rows: Record<string, string | number | null>[];
  total: number;
  truncated: boolean;
  summary: { label: string; value: number | string; type: 'int' | 'money' | 'percent' | 'text' }[];
}
export interface Initial {
  report: string;
  preset: string;
  from: string;
  to: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function ReportsCenter({ initial }: { initial: Initial }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [key, setKey] = useState(initial.report);
  const [preset, setPreset] = useState(initial.preset || 'month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [branchId, setBranchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [managerId, setManagerId] = useState('');
  const [data, setData] = useState<Result | null>(null);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    fetchJson<Meta & { error?: string }>('/api/reports/meta').then((r) => {
      if (off) return;
      if (!r.ok) {
        setError(r.data.error ?? "Hisobotlar ro'yxatini yuklab bo'lmadi");
        return;
      }
      setMeta(r.data);
      setKey((k) => (k && r.data.reports.some((x) => x.key === k) ? k : (r.data.reports[0]?.key ?? '')));
    });
    return () => {
      off = true;
    };
  }, []);

  const def = meta?.reports.find((r) => r.key === key) ?? null;
  const uses = useCallback((f: string) => !!def?.filters.includes(f), [def]);

  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (uses('range')) {
      q.set('preset', preset);
      if (preset === 'custom') {
        if (from) q.set('from', from);
        if (to) q.set('to', to);
      }
    }
    if (uses('branch') && branchId) q.set('branchId', branchId);
    if (uses('course') && courseId) q.set('courseId', courseId);
    if (uses('group') && groupId) q.set('groupId', groupId);
    if (uses('teacher') && teacherId) q.set('teacherId', teacherId);
    if (uses('manager') && managerId) q.set('managerId', managerId);
    return q.toString();
  }, [uses, preset, from, to, branchId, courseId, groupId, teacherId, managerId]);

  const reqId = `${key}?${query}`;
  const ready = !!key && !!def && !(preset === 'custom' && uses('range') && (!from || !to));
  const loading = ready && done !== reqId;

  useEffect(() => {
    if (!ready) return;
    let off = false;
    fetchJson<Result & { error?: string }>(`/api/reports/${key}?${query}`).then((r) => {
      if (off) return;
      if (!r.ok) {
        setData(null);
        setError(r.data.error ?? "Hisobotni yuklab bo'lmadi");
      } else {
        setData(r.data);
        setError('');
      }
      setDone(`${key}?${query}`);
    });
    return () => {
      off = true;
    };
  }, [ready, key, query]);

  useEffect(() => {
    const q = new URLSearchParams();
    if (key) q.set('report', key);
    if (preset !== 'month') q.set('preset', preset);
    if (preset === 'custom') {
      if (from) q.set('from', from);
      if (to) q.set('to', to);
    }
    window.history.replaceState(null, '', `?${q.toString()}`);
  }, [key, preset, from, to]);

  const groupsShown = (meta?.groups ?? []).filter(
    (g) => (!courseId || g.courseId === courseId) && (!teacherId || g.teacherId === teacherId) && (!branchId || g.branchId === branchId)
  );

  const byGroup = useMemo(() => {
    const m = new Map<string, { label: string; items: MetaReport[] }>();
    for (const r of meta?.reports ?? []) {
      const e = m.get(r.group) ?? { label: r.groupLabel, items: [] };
      e.items.push(r);
      m.set(r.group, e);
    }
    return [...m.values()];
  }, [meta]);

  const print = () => {
    if (!data) return;
    const head = data.columns.map((c) => `<th>${esc(c.label)}</th>`).join('');
    const body = data.rows
      .map((r) => `<tr>${data.columns.map((c) => `<td class="${c.type === 'money' || c.type === 'int' || c.type === 'percent' ? 'n' : ''}">${esc(formatCell(c.type, r[c.key]))}</td>`).join('')}</tr>`)
      .join('');
    const sum = data.summary.map((s) => `<b>${esc(s.label)}:</b> ${esc(formatCell(s.type === 'text' ? 'text' : s.type, s.value))}`).join(' &nbsp;·&nbsp; ');
    const range = data.range ? `${data.range.from} — ${data.range.to}` : 'Joriy holat';
    printHtml(
      `<!doctype html><html><head><meta charset="utf-8"><title>${esc(data.report.label)}</title><style>
      @page{size:A4 landscape;margin:10mm}body{font:11px/1.4 Arial,sans-serif;color:#111}
      h1{font-size:16px;margin:0 0 4px}p{margin:0 0 8px;color:#444}
      table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:3px 5px;text-align:left;vertical-align:top}
      th{background:#eee}td.n{text-align:right;white-space:nowrap}</style></head><body>
      <h1>${esc(data.report.label)}</h1><p>${esc(range)}${data.truncated ? ' · birinchi qatorlar' : ''}</p><p>${sum}</p>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`,
      { widthMm: 297, heightMm: 210 }
    );
  };

  const sel = (label: string, value: string, set: (v: string) => void, opts: { id: string; name: string }[], all: string) => (
    <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
      {label}
      <select className={inputClass} value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
        <option value="">{all}</option>
        {opts.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="space-y-5">
      <PageTitle
        icon={<FileText className="w-5 h-5" />}
        title="Hisobotlar markazi"
        description="Tayyor hisobotlar: davr va filtrlar bo'yicha ko'rish, Excelga yuklash va chop etish."
      />

      <Card className="space-y-3">
        {byGroup.map((g) => (
          <div key={g.label} className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-muted w-24 shrink-0">{g.label}</span>
            {g.items.map((r) => (
              <button
                key={r.key}
                type="button"
                data-testid={`report-${r.key}`}
                onClick={() => setKey(r.key)}
                aria-pressed={key === r.key}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${key === r.key ? 'bg-primary text-white border-primary' : 'bg-surface text-fg-2 border-border hover:bg-surface-2'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        ))}
        {!meta && !error && <Skeleton className="h-16 rounded-xl" />}
      </Card>

      {def && (
        <Card className="flex flex-wrap items-end gap-3">
          {uses('range') && (
            <>
              <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
                Davr
                <select className={inputClass} value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Davr">
                  {(meta?.presets ?? []).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              {preset === 'custom' && (
                <>
                  <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
                    Dan
                    <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
                  </label>
                  <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
                    Gacha
                    <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
                  </label>
                </>
              )}
            </>
          )}
          {uses('branch') && sel('Filial', branchId, setBranchId, meta?.branches ?? [], 'Barcha filiallar')}
          {uses('course') && sel('Kurs', courseId, (v) => { setCourseId(v); setGroupId(''); }, meta?.courses ?? [], 'Barcha kurslar')}
          {uses('group') && sel('Guruh', groupId, setGroupId, groupsShown, 'Barcha guruhlar')}
          {uses('teacher') && sel("O'qituvchi", teacherId, (v) => { setTeacherId(v); setGroupId(''); }, (meta?.teachers ?? []).map((t) => ({ id: t.id, name: t.fullName })), "Barcha o'qituvchilar")}
          {uses('manager') && sel("Mas'ul menejer", managerId, setManagerId, (meta?.managers ?? []).map((t) => ({ id: t.id, name: t.fullName })), 'Barchasi')}
          <div className="ml-auto flex gap-2">
            {meta?.canExport && (
              <a
                href={`/api/reports/${key}?${query}${query ? '&' : ''}format=xlsx`}
                className="inline-flex items-center justify-center gap-2 rounded-xl font-semibold px-4 py-2.5 text-sm bg-surface border border-border text-fg-2 hover:bg-surface-2"
                data-testid="export-xlsx"
              >
                <Download className="w-4 h-4" /> Excel
              </a>
            )}
            {meta?.canExport && (
              <Button variant="secondary" icon={<Printer className="w-4 h-4" />} onClick={print} disabled={!data || loading} data-testid="print-report">
                Chop etish
              </Button>
            )}
          </div>
        </Card>
      )}

      {error && (
        <Card role="alert" className="text-danger-ink border-danger-line">
          {error}
        </Card>
      )}

      {loading && <Skeleton className="h-48 rounded-2xl" />}

      {data && !loading && (
        <Card className="space-y-3" data-testid="report-result">
          <div>
            <h2 className="text-lg font-bold text-fg">{data.report.label}</h2>
            <p className="text-xs text-muted">
              {data.report.description}
              {data.range && ` · Davr: ${data.range.from} — ${data.range.to}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-3" data-testid="report-summary">
            {data.summary.map((s) => (
              <div key={s.label} className="rounded-xl bg-surface-2 border border-border px-3 py-2">
                <div className="text-[11px] text-muted">{s.label}</div>
                <div className="text-base font-bold tabular-nums">{formatCell(s.type === 'text' ? 'text' : s.type, s.value)}</div>
              </div>
            ))}
          </div>
          {data.truncated && (
            <p className="text-xs text-warning-ink" role="status">
              Jami {data.total} qator; birinchi {data.rows.length} tasi ko&apos;rsatildi. To&apos;liq ro&apos;yxat uchun davrni toraytiring.
            </p>
          )}
          {data.rows.length === 0 ? (
            <EmptyState title="Ma'lumot topilmadi" description="Tanlangan davr va filtrlar bo'yicha yozuv yo'q." />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="min-w-full text-sm" data-testid="report-table">
                <thead>
                  <tr className="text-left text-xs text-muted border-b border-border">
                    {data.columns.map((c) => (
                      <th key={c.key} className="py-2 pr-4 font-semibold whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr key={i} className="border-b border-border/60">
                      {data.columns.map((c) => (
                        <td key={c.key} className={`py-1.5 pr-4 ${c.type === 'money' || c.type === 'int' || c.type === 'percent' ? 'text-right tabular-nums whitespace-nowrap' : c.type === 'date' || c.type === 'datetime' ? 'whitespace-nowrap' : ''}`}>
                          {formatCell(c.type, r[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
