'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, BarChart3, ChevronLeft, ChevronRight, Info, Minus } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { PageTitle } from '@/components/ui/PageHeader';
import Tabs, { type TabItem } from '@/components/ui/Tabs';
import { Card } from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { inputClass } from '@/components/ui/Field';
import { METRIC_BY_KEY } from '@/lib/analytics-core';

interface Delta {
  abs: number;
  pct: number | null;
}
interface Metric {
  key: string;
  label: string;
  definition: string;
  unit: 'count' | 'money' | 'percent' | 'score';
  good: 'up' | 'down' | 'neutral';
  snapshot: boolean;
  value: number | null;
  previous: number | null;
  delta: Delta | null;
  count: number;
}
interface Meta {
  tabs: { key: string; label: string }[];
  branches: { id: string; name: string }[];
  presets: { key: string; label: string }[];
  today: string;
}
interface TabData {
  tab: string;
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
  metrics: Metric[];
  extras: Record<string, unknown>;
}
interface DrillRow {
  id: string;
  title: string;
  sub?: string | null;
  date?: string | null;
  amount?: number | null;
  value?: number | null;
  href?: string | null;
}
interface DrillData {
  metric: { key: string; label: string; definition: string; unit: Metric['unit'] };
  total: number;
  summary: { value: number | null; count: number; sum: number; num: number; den: number };
  page: number;
  pageSize: number;
  rows: DrillRow[];
}
interface DrillTarget {
  key: string;
  dim?: string;
  value?: string;
  title?: string;
}
export interface Initial {
  tab: string;
  preset: string;
  from: string;
  to: string;
  branchId: string;
}

const nf = new Intl.NumberFormat('ru-RU');
function fmt(v: number | null, unit: Metric['unit']): string {
  if (v === null) return '—';
  if (unit === 'money') return `${nf.format(v)} so'm`;
  if (unit === 'percent') return `${v}%`;
  return nf.format(v);
}
const fmtRange = (r: { from: string; to: string }) => (r.from === r.to ? r.from : `${r.from} — ${r.to}`);

export default function AnalyticsCenter({ initial }: { initial: Initial }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState(initial.tab);
  const [preset, setPreset] = useState(initial.preset || 'month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [branchId, setBranchId] = useState(initial.branchId);
  const [data, setData] = useState<TabData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<DrillTarget | null>(null);

  useEffect(() => {
    fetchJson<Meta & { error?: string }>('/api/analytics/meta').then(({ ok, data: m }) => {
      if (!ok) {
        setError(m.error || "Tahlil markazini yuklab bo'lmadi");
        setLoading(false);
        return;
      }
      setMeta(m);
      setTab((cur) => (m.tabs.some((t) => t.key === cur) ? cur : m.tabs[0]?.key ?? ''));
    });
  }, []);

  const query = useMemo(() => {
    const sp = new URLSearchParams({ preset });
    if (preset === 'custom') {
      if (from) sp.set('from', from);
      if (to) sp.set('to', to);
    }
    if (branchId) sp.set('branchId', branchId);
    return sp.toString();
  }, [preset, from, to, branchId]);

  useEffect(() => {
    if (!tab) return;
    if (preset === 'custom' && (!from || !to)) return;
    window.history.replaceState(null, '', `/dashboard/analytics?tab=${tab}&${query}`);
    fetchJson<TabData & { error?: string }>(`/api/analytics/${tab}?${query}`).then(({ ok, data: d }) => {
      if (ok) {
        setData(d);
        setError('');
      } else setError(d.error || "Ma'lumotni yuklab bo'lmadi");
      setLoading(false);
    });
  }, [tab, query, preset, from, to]);

  const change = useCallback(<T,>(setter: (v: T) => void, v: T) => {
    setLoading(true);
    setter(v);
  }, []);

  const tabItems: TabItem<string>[] = (meta?.tabs ?? []).map((t) => ({ value: t.key, label: t.label }));

  return (
    <div className="space-y-5">
      <PageTitle
        icon={<BarChart3 className="w-5 h-5" />}
        title="Tahlil markazi"
        description="Markaz holati: davr, filial va oldingi davr bilan taqqoslash. Ko'rsatkichni bossangiz, uning ro'yxati ochiladi."
      />

      <Card className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
          Davr
          <select className={inputClass} value={preset} onChange={(e) => change(setPreset, e.target.value)} aria-label="Davr">
            {(meta?.presets ?? [{ key: 'month', label: 'Shu oy' }]).map((p) => (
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
              <input type="date" className={inputClass} value={from} onChange={(e) => change(setFrom, e.target.value)} />
            </label>
            <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
              Gacha
              <input type="date" className={inputClass} value={to} onChange={(e) => change(setTo, e.target.value)} />
            </label>
          </>
        )}
        <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
          Filial
          <select className={inputClass} value={branchId} onChange={(e) => change(setBranchId, e.target.value)} aria-label="Filial">
            <option value="">Barcha filiallar</option>
            {(meta?.branches ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <p className="text-xs text-muted ml-auto" data-testid="range-info">
            Davr: {fmtRange(data.range)} · Taqqoslash: {fmtRange(data.previousRange)}
          </p>
        )}
      </Card>

      {tabItems.length > 0 && (
        <div className="relative overflow-x-auto">
          <Tabs items={tabItems} value={tab} onChange={(v) => change(setTab, v)} label="Tahlil bo'limlari" />
        </div>
      )}

      {error && (
        <Card role="alert" className="text-danger-ink border-danger-line">
          {error}
        </Card>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        data && (
          <div className={loading ? 'opacity-60 transition' : 'transition'} aria-busy={loading}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.metrics.map((m) => (
                <KpiCard key={m.key} m={m} onOpen={() => setTarget({ key: m.key })} />
              ))}
            </div>
            <Extras tab={data.tab} extras={data.extras} onDrill={setTarget} />
          </div>
        )
      )}

      {target && (
        <DrillModal
          target={target}
          query={query}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}

function KpiCard({ m, onOpen }: { m: Metric; onOpen: () => void }) {
  const d = m.delta;
  let tone = 'text-muted';
  let Icon = Minus;
  if (d && d.abs !== 0) {
    Icon = d.abs > 0 ? ArrowUpRight : ArrowDownRight;
    const positive = d.abs > 0;
    tone =
      m.good === 'neutral'
        ? 'text-fg-2'
        : (m.good === 'up') === positive
          ? 'text-success-ink'
          : 'text-danger-ink';
  }
  return (
    <Card className="flex flex-col gap-2" data-testid={`kpi-${m.key}`}>
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="text-left text-sm font-semibold text-fg-2 hover:text-fg underline-offset-2 hover:underline">
          {m.label}
        </button>
        <span title={m.definition} className="text-muted" aria-label={`Ta'rif: ${m.definition}`}>
          <Info className="w-4 h-4" />
        </span>
      </div>
      <button type="button" onClick={onOpen} className="text-left text-2xl font-bold text-fg tabular-nums" data-testid={`kpi-value-${m.key}`}>
        {fmt(m.value, m.unit)}
      </button>
      <div className={`text-xs flex items-center gap-1 ${tone}`}>
        {m.snapshot ? (
          <span className="text-muted">Joriy holat (tarixi saqlanmaydi)</span>
        ) : d ? (
          <>
            <Icon className="w-3.5 h-3.5" />
            <span>
              {d.abs > 0 ? '+' : ''}
              {m.unit === 'money' ? nf.format(d.abs) : d.abs}
              {d.pct !== null ? ` (${d.pct > 0 ? '+' : ''}${d.pct}%)` : ''}
            </span>
            <span className="text-muted">· oldin: {fmt(m.previous, m.unit)}</span>
          </>
        ) : (
          <span className="text-muted">Taqqoslab bo&apos;lmaydi · oldin: {fmt(m.previous, m.unit)}</span>
        )}
      </div>
      <p className="text-[11px] leading-snug text-muted line-clamp-2">{m.definition}</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Qo'shimcha jadvallar va grafiklar
// ---------------------------------------------------------------------------

interface BRow {
  key: string;
  label: string;
  total?: number;
  enrolled?: number;
  lost?: number;
  conversion?: number | null;
}

function SimpleTable({
  title,
  cols,
  rows,
  onRow,
}: {
  title: string;
  cols: { head: string; cell: (r: Record<string, unknown>) => React.ReactNode; align?: 'right' }[];
  rows: Record<string, unknown>[];
  onRow?: (r: Record<string, unknown>) => void;
}) {
  return (
    <Card className="mt-4">
      <h3 className="text-sm font-bold text-fg mb-3">{title}</h3>
      {rows.length === 0 ? (
        <EmptyState compact title="Ma'lumot yo'q" />
      ) : (
        <div className="relative overflow-x-auto relative">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                {cols.map((c) => (
                  <th key={c.head} className={`py-1.5 pr-3 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={String(r.key ?? i)}
                  className={`border-t border-border ${onRow ? 'cursor-pointer hover:bg-surface-2' : ''}`}
                  onClick={onRow ? () => onRow(r) : undefined}
                >
                  {cols.map((c) => (
                    <td key={c.head} className={`py-1.5 pr-3 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Bars({ title, data, unit }: { title: string; data: { key: string; value: number }[]; unit: Metric['unit'] }) {
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  return (
    <Card className="mt-4">
      <h3 className="text-sm font-bold text-fg mb-3">{title}</h3>
      {data.length === 0 ? (
        <EmptyState compact title="Ma'lumot yo'q" />
      ) : (
        <div className="relative overflow-x-auto relative">
          <div className="flex items-end gap-2 h-36 min-w-max" role="img" aria-label={title}>
            {data.map((d) => (
              <div key={d.key} className="flex flex-col items-center justify-end gap-1 w-14 h-full" title={`${d.key}: ${fmt(d.value, unit)}`}>
                <div className={`w-8 rounded-t ${d.value < 0 ? 'bg-danger' : 'bg-primary'}`} style={{ height: `${Math.max(2, (Math.abs(d.value) / max) * 100)}%` }} />
                <span className="text-[10px] text-muted">{d.key.slice(5) || d.key}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function Extras({ tab, extras, onDrill }: { tab: string; extras: Record<string, unknown>; onDrill: (t: DrillTarget) => void }) {
  const drillBy = (key: string, dim: string) => (r: Record<string, unknown>) =>
    onDrill({ key, dim, value: String(r.key), title: String(r.label ?? '') });
  const pctCell = (v: unknown) => (v === null || v === undefined ? '—' : `${v}%`);

  if (tab === 'finance') {
    const e = extras as { series?: { key: string; payments: number; otherIncome: number; expenses: number; payroll: number; refunds: number; net: number }[] };
    const s = e.series ?? [];
    return (
      <>
        <Bars title="Daromad trendi: haqiqiy to'lovlar" data={s.map((p) => ({ key: p.key, value: p.payments }))} unit="money" />
        <SimpleTable
          title="Pul oqimi (kassa) bo'yicha davrlar"
          cols={[
            { head: 'Davr', cell: (r) => String(r.key) },
            { head: "To'lovlar", cell: (r) => nf.format(Number(r.payments)), align: 'right' },
            { head: 'Boshqa daromad', cell: (r) => nf.format(Number(r.otherIncome)), align: 'right' },
            { head: 'Qaytarish', cell: (r) => nf.format(Number(r.refunds)), align: 'right' },
            { head: 'Xarajat', cell: (r) => nf.format(Number(r.expenses)), align: 'right' },
            { head: 'Ish haqi', cell: (r) => nf.format(Number(r.payroll)), align: 'right' },
            { head: 'Sof', cell: (r) => nf.format(Number(r.net)), align: 'right' },
          ]}
          rows={s as unknown as Record<string, unknown>[]}
        />
      </>
    );
  }
  if (tab === 'sales') {
    const e = extras as { funnel?: BRow[]; bySource?: BRow[]; byManager?: BRow[]; lostReasons?: BRow[]; byCampaign?: BRow[] };
    const convCols = [
      { head: 'Nomi', cell: (r: Record<string, unknown>) => String(r.label) },
      { head: 'Lidlar', cell: (r: Record<string, unknown>) => String(r.total), align: 'right' as const },
      { head: 'Aylangan', cell: (r: Record<string, unknown>) => String(r.enrolled), align: 'right' as const },
      { head: 'Rad etilgan', cell: (r: Record<string, unknown>) => String(r.lost), align: 'right' as const },
      { head: 'Konversiya', cell: (r: Record<string, unknown>) => pctCell(r.conversion), align: 'right' as const },
    ];
    const rows = (v?: BRow[]) => (v ?? []) as unknown as Record<string, unknown>[];
    return (
      <>
        <SimpleTable
          title="Lid voronkasi (bosqichlar)"
          cols={[
            { head: 'Bosqich', cell: (r) => String(r.label) },
            { head: 'Lidlar', cell: (r) => String(r.total), align: 'right' },
          ]}
          rows={rows(e.funnel)}
          onRow={drillBy('leads_new', 'stage')}
        />
        <SimpleTable title="Manbalar" cols={convCols} rows={rows(e.bySource)} onRow={drillBy('leads_new', 'source')} />
        <SimpleTable title="Menejerlar bo'yicha konversiya" cols={convCols} rows={rows(e.byManager)} onRow={drillBy('leads_new', 'manager')} />
        <SimpleTable
          title="Rad etish sabablari"
          cols={[
            { head: 'Sabab', cell: (r) => String(r.label) },
            { head: 'Lidlar', cell: (r) => String(r.total), align: 'right' },
          ]}
          rows={rows(e.lostReasons)}
          onRow={drillBy('leads_lost', 'reason')}
        />
        <SimpleTable title="Marketing kampaniyalari (UTM)" cols={convCols} rows={rows(e.byCampaign)} onRow={drillBy('leads_new', 'campaign')} />
      </>
    );
  }
  if (tab === 'education') {
    const e = extras as {
      attendanceTrend?: { key: string; rate: number | null }[];
      gradeTrend?: { key: string; avg: number | null }[];
      teachers?: { key: string; label: string; attendanceRate: number | null; records: number; avgGrade: number | null; graded: number; missing: number }[];
    };
    return (
      <>
        <Bars title="Davomat trendi (%)" data={(e.attendanceTrend ?? []).map((p) => ({ key: p.key, value: p.rate ?? 0 }))} unit="percent" />
        <Bars title="Baholar trendi (o'rtacha ball)" data={(e.gradeTrend ?? []).map((p) => ({ key: p.key, value: p.avg ?? 0 }))} unit="score" />
        <SimpleTable
          title="O'qituvchilar samaradorligi"
          cols={[
            { head: "O'qituvchi", cell: (r) => String(r.label) },
            { head: 'Davomat', cell: (r) => pctCell(r.attendanceRate), align: 'right' },
            { head: 'Yozuvlar', cell: (r) => String(r.records), align: 'right' },
            { head: "O'rtacha baho", cell: (r) => (r.avgGrade === null ? '—' : String(r.avgGrade)), align: 'right' },
            { head: 'Belgilanmagan', cell: (r) => String(r.missing), align: 'right' },
          ]}
          rows={(e.teachers ?? []) as unknown as Record<string, unknown>[]}
          onRow={drillBy('attendance_records', 'teacher')}
        />
      </>
    );
  }
  if (tab === 'schedule') {
    const e = extras as { teacherLoad?: { key: string; label: string; lessons: number; hours: number }[]; roomLoad?: { key: string; label: string; sub: string; percent: number | null }[] };
    return (
      <>
        <SimpleTable
          title="O'qituvchi yuklamasi"
          cols={[
            { head: "O'qituvchi", cell: (r) => String(r.label) },
            { head: 'Darslar', cell: (r) => String(r.lessons), align: 'right' },
            { head: 'Soat', cell: (r) => String(r.hours), align: 'right' },
          ]}
          rows={(e.teacherLoad ?? []) as unknown as Record<string, unknown>[]}
          onRow={drillBy('lessons_scheduled', 'teacher')}
        />
        <SimpleTable
          title="Xonalar bandligi"
          cols={[
            { head: 'Xona', cell: (r) => String(r.label) },
            { head: 'Band / mavjud', cell: (r) => String(r.sub) },
            { head: 'Bandlik', cell: (r) => pctCell(r.percent), align: 'right' },
          ]}
          rows={(e.roomLoad ?? []) as unknown as Record<string, unknown>[]}
          onRow={drillBy('lessons_scheduled', 'room')}
        />
      </>
    );
  }
  if (tab === 'staff') {
    const e = extras as { managers?: BRow[]; teachers?: Record<string, unknown>[]; cashiers?: { key: string; label: string; count: number; amount: number }[] };
    return (
      <>
        {e.managers && (
          <SimpleTable
            title="Menejerlar (lid → o'quvchi)"
            cols={[
              { head: 'Menejer', cell: (r) => String(r.label) },
              { head: 'Lidlar', cell: (r) => String(r.total), align: 'right' },
              { head: 'Aylangan', cell: (r) => String(r.enrolled), align: 'right' },
              { head: 'Konversiya', cell: (r) => pctCell(r.conversion), align: 'right' },
            ]}
            rows={e.managers as unknown as Record<string, unknown>[]}
            onRow={drillBy('leads_new', 'manager')}
          />
        )}
        {e.teachers && (
          <SimpleTable
            title="O'qituvchilar"
            cols={[
              { head: "O'qituvchi", cell: (r) => String(r.label) },
              { head: 'Davomat', cell: (r) => pctCell(r.attendanceRate), align: 'right' },
              { head: "O'rtacha baho", cell: (r) => (r.avgGrade === null ? '—' : String(r.avgGrade)), align: 'right' },
              { head: 'Belgilanmagan', cell: (r) => String(r.missing), align: 'right' },
            ]}
            rows={e.teachers}
          />
        )}
        {e.cashiers && (
          <SimpleTable
            title="Kassirlar: qabul qilingan to'lovlar"
            cols={[
              { head: 'Xodim', cell: (r) => String(r.label) },
              { head: 'Soni', cell: (r) => String(r.count), align: 'right' },
              { head: 'Summa', cell: (r) => `${nf.format(Number(r.amount))} so'm`, align: 'right' },
            ]}
            rows={e.cashiers as unknown as Record<string, unknown>[]}
            onRow={drillBy('staff_payments', 'cashier')}
          />
        )}
      </>
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Drill-down
// ---------------------------------------------------------------------------

function DrillModal({ target, query, onClose }: { target: DrillTarget; query: string; onClose: () => void }) {
  const def = METRIC_BY_KEY.get(target.key);
  const [page, setPage] = useState(0);
  const [res, setRes] = useState<DrillData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!def) return;
    const sp = new URLSearchParams(query);
    sp.set('drill', target.key);
    if (target.dim && target.value !== undefined) {
      sp.set('dim', target.dim);
      sp.set('value', target.value);
    }
    sp.set('page', String(page));
    fetchJson<DrillData & { error?: string }>(`/api/analytics/${def.tab}?${sp.toString()}`).then(({ ok, data }) => {
      if (ok) setRes(data);
      else setError(data.error || "Ro'yxatni yuklab bo'lmadi");
    });
  }, [def, target, query, page]);

  const unit = res?.metric.unit ?? 'count';
  const pages = res ? Math.max(1, Math.ceil(res.total / res.pageSize)) : 1;
  return (
    <Modal open title={`${def?.label ?? 'Ro\'yxat'}${target.title ? ` — ${target.title}` : ''}`} onClose={onClose} size="lg">
      {error && <p role="alert" className="text-danger-ink text-sm">{error}</p>}
      {!res && !error && <Skeleton className="h-40 rounded-xl" />}
      {res && (
        <div className="space-y-3" data-testid="drill">
          <p className="text-xs text-muted">{res.metric.definition}</p>
          <p className="text-sm font-semibold text-fg" data-testid="drill-summary">
            Jami: {res.total} ta qator
            {unit === 'money' && ` · ${nf.format(res.summary.sum)} so'm`}
            {(unit === 'percent' && res.summary.den > 0) && ` · ${res.summary.num} / ${res.summary.den} = ${res.summary.value}%`}
            {unit === 'score' && res.summary.value !== null && ` · o'rtacha ${res.summary.value}`}
          </p>
          {res.rows.length === 0 ? (
            <EmptyState compact title="Ro'yxat bo'sh" />
          ) : (
            <div className="relative overflow-x-auto relative max-h-[50vh] overflow-y-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted sticky top-0 bg-surface">
                    <th className="py-1.5 pr-3 font-semibold">Nomi</th>
                    <th className="py-1.5 pr-3 font-semibold">Izoh</th>
                    <th className="py-1.5 pr-3 font-semibold">Sana</th>
                    <th className="py-1.5 font-semibold text-right">Summa / qiymat</th>
                  </tr>
                </thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={r.id} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        {r.href ? (
                          <Link href={r.href} className="text-primary-ink hover:underline">
                            {r.title}
                          </Link>
                        ) : (
                          r.title
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-muted">{r.sub ?? ''}</td>
                      <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{r.date ?? ''}</td>
                      <td className="py-1.5 text-right tabular-nums">
                        {r.amount !== null && r.amount !== undefined ? nf.format(r.amount) : r.value !== null && r.value !== undefined ? String(r.value) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between">
              <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="w-4 h-4" /> Oldingi
              </Button>
              <span className="text-xs text-muted">
                {page + 1} / {pages}
              </span>
              <Button variant="secondary" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
                Keyingi <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
