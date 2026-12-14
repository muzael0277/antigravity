'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, History, Loader2, Search } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import { ROLE_LABELS, SECTIONS, type RoleName } from '@/lib/access-core';
import { AUDIT_ACTIONS, AUDIT_ACTION_LABELS, type AuditAction } from '@/lib/audit-core';

interface AuditItem {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  section: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

interface AuditResponse {
  items: AuditItem[];
  total: number;
  page: number;
  pages: number;
  actors: { id: string; name: string }[];
  error?: string;
}

const SECTION_LABELS: Record<string, string> = {
  ...Object.fromEntries(SECTIONS.map((s) => [s.key, s.label])),
  auth: 'Tizimga kirish',
  roles: 'Rollar va huquqlar',
};

const ACTION_CLS: Record<string, string> = {
  CREATE: 'bg-emerald-50 text-emerald-700',
  UPDATE: 'bg-blue-50 text-blue-700',
  DELETE: 'bg-rose-50 text-rose-700',
  ARCHIVE: 'bg-amber-50 text-amber-700',
  RESTORE: 'bg-teal-50 text-teal-700',
  CANCEL: 'bg-rose-50 text-rose-700',
  REFUND: 'bg-orange-50 text-orange-700',
  SEND: 'bg-indigo-50 text-indigo-700',
  LOGIN: 'bg-slate-100 text-slate-600',
};

const inputCls =
  'px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white transition';

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function fmtValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'ha' : "yo'q";
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return v.toLocaleString('ru-RU');
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.length ? v.join(', ') : '—';
  return JSON.stringify(v);
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function Changes({ item }: { item: AuditItem }) {
  const before = asRecord(item.before);
  const after = asRecord(item.after);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  if (keys.length === 0) {
    return <p className="text-xs text-slate-400">Qo&apos;shimcha ma&apos;lumot yo&apos;q.</p>;
  }
  const hasBefore = item.before !== null && item.before !== undefined;
  const hasAfter = item.after !== null && item.after !== undefined;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-slate-400">
          <tr>
            <th className="text-left font-semibold py-1 pr-3 w-48">Maydon</th>
            {hasBefore && <th className="text-left font-semibold py-1 pr-3">Oldin</th>}
            {hasAfter && <th className="text-left font-semibold py-1">Keyin</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {keys.map((k) => (
            <tr key={k} className="align-top">
              <td className="py-1.5 pr-3 font-medium text-slate-600 break-all">{SECTION_LABELS[k] ?? k}</td>
              {hasBefore && (
                <td className="py-1.5 pr-3 text-rose-700 break-all whitespace-pre-wrap">{fmtValue(before[k])}</td>
              )}
              {hasAfter && (
                <td className="py-1.5 text-emerald-700 break-all whitespace-pre-wrap">{fmtValue(after[k])}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {(item.entityType || item.ip) && (
        <p className="mt-2 text-[11px] text-slate-400">
          {item.entityType && `${item.entityType}${item.entityId ? ` · ${item.entityId}` : ''}`}
          {item.ip && ` · IP ${item.ip}`}
        </p>
      )}
    </div>
  );
}

interface Filters {
  actorId: string;
  section: string;
  action: string;
  from: string;
  to: string;
  q: string;
}

const EMPTY: Filters = { actorId: '', section: '', action: '', from: '', to: '', q: '' };

function buildUrl(f: Filters, page: number) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v.trim()) p.set(k, v.trim());
  p.set('page', String(page));
  return `/api/audit?${p.toString()}`;
}

export default function AuditLogViewer() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchJson<AuditResponse>(buildUrl(applied, page)).then(({ ok, data: d }) => {
      if (ignore) return;
      if (ok) {
        setData(d);
        setError('');
      } else setError(d?.error || "Ma'lumotni yuklab bo'lmadi");
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [applied, page]);

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setPage(1);
    setApplied({ ...filters });
  }

  function setField<K extends keyof Filters>(k: K, v: Filters[K], immediate = false) {
    const next = { ...filters, [k]: v };
    setFilters(next);
    if (immediate) {
      setLoading(true);
      setPage(1);
      setApplied(next);
    }
  }

  function goto(p: number) {
    setLoading(true);
    setOpen(null);
    setPage(p);
  }

  const items = data?.items ?? [];
  const hasFilters = Object.values(applied).some((v) => v);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
          <History className="w-6 h-6 text-blue-600" />
          Faollik tarixi
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Kim, qachon, qaysi bo&apos;limda nima o&apos;zgartirgani. Parol va maxfiy kalitlar yozilmaydi.
        </p>
      </div>

      <form
        onSubmit={submit}
        className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
      >
        <select
          aria-label="Xodim"
          className={inputCls}
          value={filters.actorId}
          onChange={(e) => setField('actorId', e.target.value, true)}
        >
          <option value="">Barcha xodimlar</option>
          {(data?.actors ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Bo'lim"
          className={inputCls}
          value={filters.section}
          onChange={(e) => setField('section', e.target.value, true)}
        >
          <option value="">Barcha bo&apos;limlar</option>
          {Object.entries(SECTION_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Amal"
          className={inputCls}
          value={filters.action}
          onChange={(e) => setField('action', e.target.value, true)}
        >
          <option value="">Barcha amallar</option>
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {AUDIT_ACTION_LABELS[a]}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Sanadan"
          className={inputCls}
          value={filters.from}
          onChange={(e) => setField('from', e.target.value, true)}
        />
        <input
          type="date"
          aria-label="Sanagacha"
          className={inputCls}
          value={filters.to}
          onChange={(e) => setField('to', e.target.value, true)}
        />
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            placeholder="Qidirish..."
            aria-label="Qidirish"
            className={`${inputCls} w-full pl-9`}
            value={filters.q}
            onChange={(e) => setField('q', e.target.value)}
          />
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setFilters(EMPTY);
              setLoading(true);
              setPage(1);
              setApplied(EMPTY);
            }}
            className="text-xs text-slate-500 hover:text-slate-700 text-left cursor-pointer lg:col-span-6"
          >
            Filtrlarni tozalash
          </button>
        )}
      </form>

      {error && (
        <div role="alert" className="p-3 rounded-xl text-sm border bg-red-50 border-red-200 text-red-700">
          {error}
        </div>
      )}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between text-sm">
          <span className="text-slate-500">
            {data ? `Jami: ${data.total.toLocaleString('ru-RU')} ta yozuv` : ''}
          </span>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="text-left font-semibold px-4 py-2.5 w-36">Vaqt</th>
                <th className="text-left font-semibold px-4 py-2.5">Xodim</th>
                <th className="text-left font-semibold px-4 py-2.5">Bo&apos;lim</th>
                <th className="text-left font-semibold px-4 py-2.5">Amal</th>
                <th className="text-left font-semibold px-4 py-2.5">Tavsif</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Yozuvlar topilmadi
                  </td>
                </tr>
              )}
              {items.map((it) => {
                const expanded = open === it.id;
                return (
                  <Fragment key={it.id}>
                    <tr
                      className="hover:bg-slate-50/60 cursor-pointer"
                      onClick={() => setOpen(expanded ? null : it.id)}
                    >
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{fmtTime(it.createdAt)}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-800">{it.actorName || 'Tizim'}</p>
                        {it.actorRole && (
                          <p className="text-xs text-slate-400">
                            {ROLE_LABELS[it.actorRole as RoleName] ?? it.actorRole}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{SECTION_LABELS[it.section] ?? it.section}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                            ACTION_CLS[it.action] ?? 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {AUDIT_ACTION_LABELS[it.action as AuditAction] ?? it.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{it.summary}</td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          aria-label={expanded ? 'Yopish' : 'Batafsil'}
                          aria-expanded={expanded}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
                        >
                          <ChevronDown className={`w-4 h-4 transition ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={6} className="px-4 py-3">
                          <Changes item={it} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && data.pages > 1 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-sm">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => goto(page - 1)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" /> Oldingi
            </button>
            <span className="text-slate-500">
              {page} / {data.pages}
            </span>
            <button
              type="button"
              disabled={page >= data.pages || loading}
              onClick={() => goto(page + 1)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              Keyingi <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
