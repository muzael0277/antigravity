'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlarmClock,
  Ban,
  Check,
  Edit3,
  GraduationCap,
  Phone,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { PageTitle } from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import { Badge, type Tone } from '@/components/ui/Badge';
import { inputClass } from '@/components/ui/Field';
import Tabs, { type TabItem } from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import {
  CONVERSION_STATE_LABELS,
  FOLLOWUP_URGENCY_LABELS,
  TRIAL_STATUS_LABELS,
  TRIAL_TABS,
  TRIAL_TAB_LABELS,
  type ConversionState,
  type TrialStatus,
  type TrialTab,
  type TrialTabCounts,
} from '@/lib/trial-core';
import {
  TrialCancelModal,
  TrialConvertModal,
  TrialFormModal,
  TrialRejectModal,
  TrialResultModal,
} from '@/components/trials/TrialModals';
import {
  fmtTashkentDateTime,
  type TrialItem,
  type TrialPerms,
  type TrialsListResponse,
} from '@/components/trials/types';

interface Filters {
  q: string;
  branchId: string;
  groupId: string;
  teacherId: string;
  responsibleId: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = {
  q: '',
  branchId: '',
  groupId: '',
  teacherId: '',
  responsibleId: '',
  from: '',
  to: '',
};

const ZERO_COUNTS: TrialTabCounts = {
  upcoming: 0,
  today: 0,
  completed: 0,
  attended: 0,
  absent: 0,
  converted: 0,
  rejected: 0,
};

const NO_PERMS: TrialPerms = {
  view: false,
  edit: false,
  createLead: false,
  convert: false,
  enrollGroup: false,
  isAdmin: false,
};

const ATTENDANCE_TONE: Record<string, Tone> = {
  SCHEDULED: 'info',
  ATTENDED: 'success',
  ABSENT: 'danger',
  CANCELLED: 'neutral',
};

const CONVERSION_TONE: Record<ConversionState, Tone> = {
  PENDING: 'info',
  CONVERTED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

function buildTrialsUrl(tab: TrialTab, f: Filters): string {
  const sp = new URLSearchParams({ tab });
  if (f.q.trim()) sp.set('q', f.q.trim());
  if (f.branchId) sp.set('branchId', f.branchId);
  if (f.groupId) sp.set('groupId', f.groupId);
  if (f.teacherId) sp.set('teacherId', f.teacherId);
  if (f.responsibleId) sp.set('responsibleId', f.responsibleId);
  if (f.from) sp.set('from', f.from);
  if (f.to) sp.set('to', f.to);
  return `/api/trials?${sp.toString()}`;
}

export default function TrialsManager() {
  const [tab, setTab] = useState<TrialTab>('upcoming');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [data, setData] = useState<TrialsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [editItem, setEditItem] = useState<TrialItem | null>(null);
  const [resultModal, setResultModal] = useState<{ trial: TrialItem; initial?: 'ATTENDED' | 'ABSENT' } | null>(null);
  const [convertItem, setConvertItem] = useState<TrialItem | null>(null);
  const [rejectItem, setRejectItem] = useState<TrialItem | null>(null);
  const [cancelItem, setCancelItem] = useState<TrialItem | null>(null);

  const load = useCallback((nextTab: TrialTab, nextFilters: Filters) => {
    setLoading(true);
    setError('');
    return fetchJson<TrialsListResponse & { error?: string }>(buildTrialsUrl(nextTab, nextFilters)).then(
      ({ ok, data: res }) => {
        if (ok) setData(res);
        else setError(res.error || "Sinov darslarini yuklab bo'lmadi");
        setLoading(false);
      }
    );
  }, []);

  useEffect(() => {
    let ignore = false;
    fetchJson<TrialsListResponse & { error?: string }>(buildTrialsUrl(tab, filters)).then(({ ok, data: res }) => {
      if (ignore) return;
      if (ok) setData(res);
      else setError(res.error || "Sinov darslarini yuklab bo'lmadi");
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [tab, filters]);

  const counts = data?.counts ?? ZERO_COUNTS;
  const perms = data?.permissions ?? NO_PERMS;
  const trials = data?.trials ?? [];
  const reasonMap = useMemo(() => new Map((data?.reasons ?? []).map((r) => [r.id, r.name])), [data]);

  const tabItems: TabItem<TrialTab>[] = useMemo(
    () =>
      TRIAL_TABS.map((t) => ({
        value: t,
        label: TRIAL_TAB_LABELS[t],
        count: counts[t],
      })),
    [counts]
  );

  const hasFilters = Object.values(filters).some((v) => v.trim() !== '');

  function updateFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setLoading(true);
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function clearFilters() {
    setLoading(true);
    setFilters(EMPTY_FILTERS);
  }

  async function reopenLead(trial: TrialItem) {
    setBusyId(trial.id);
    setError('');
    const r = await sendJson(`/api/trials/${trial.id}`, 'PATCH', { action: 'reopen' });
    setBusyId('');
    if (!r.ok) return setError(r.error);
    void load(tab, filters);
  }

  return (
    <div className="space-y-5 animate-fade-in-up min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PageTitle
          icon={<UserCheck />}
          title="Sinov darslari"
          description="Sinov darslari jadvali, davomat natijasi, eslatmalar va o'quvchiga dublikatsiz aylantirish."
        />
        {perms.edit && (
          <Button icon={<Plus className="w-4 h-4" />} onClick={() => setShowCreate(true)}>
            Sinov darsiga yozish
          </Button>
        )}
      </div>

      <Tabs
        items={tabItems}
        value={tab}
        onChange={(next) => {
          setLoading(true);
          setTab(next);
        }}
        label="Sinov darslari bo'limlari"
        idPrefix="trials"
        className="w-full sm:w-fit"
      />

      <div className="bg-surface border border-border rounded-2xl p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => updateFilter('q', e.target.value)}
              placeholder="Lid, telefon, o'quvchi ID, kurs yoki guruh..."
              aria-label="Sinov darslarini qidirish"
              className={`${inputClass} pl-10`}
            />
          </div>

          <select
            aria-label="Guruh bo'yicha filtr"
            className={inputClass}
            value={filters.groupId}
            onChange={(e) => updateFilter('groupId', e.target.value)}
          >
            <option value="">Barcha guruhlar</option>
            <option value="none">Guruhsiz</option>
            {(data?.groups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            aria-label="O'qituvchi bo'yicha filtr"
            className={inputClass}
            value={filters.teacherId}
            onChange={(e) => updateFilter('teacherId', e.target.value)}
          >
            <option value="">Barcha o&apos;qituvchilar</option>
            <option value="none">O&apos;qituvchisiz</option>
            {(data?.teachers ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-center">
          {(data?.managers ?? []).length > 0 && (
            <select
              aria-label="Mas'ul xodim bo'yicha filtr"
              className={inputClass}
              value={filters.responsibleId}
              onChange={(e) => updateFilter('responsibleId', e.target.value)}
            >
              <option value="">Barcha mas&apos;ullar</option>
              <option value="none">Mas&apos;ulsiz</option>
              {(data?.managers ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          )}

          {(data?.branches ?? []).length > 1 && (
            <select
              aria-label="Filial bo'yicha filtr"
              className={inputClass}
              value={filters.branchId}
              onChange={(e) => updateFilter('branchId', e.target.value)}
            >
              <option value="">Barcha filiallar</option>
              {(data?.branches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          <input
            type="date"
            aria-label="Boshlanish sanasi"
            className={inputClass}
            value={filters.from}
            onChange={(e) => updateFilter('from', e.target.value)}
          />
          <input
            type="date"
            aria-label="Tugash sanasi"
            className={inputClass}
            value={filters.to}
            onChange={(e) => updateFilter('to', e.target.value)}
          />

          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Filtrlarni tozalash
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}

      <div className="bg-surface rounded-2xl border border-border shadow-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>
        ) : trials.length === 0 ? (
          <EmptyState
            compact
            title={`${TRIAL_TAB_LABELS[tab]} bo'limida sinov darslari yo'q`}
            description="Yangi sinov darsiga yozish uchun yuqoridagi tugmani bosing yoki boshqa bo'limni tanlang."
          />
        ) : (
          <div className="relative overflow-x-auto relative">
            <table className="w-full text-left text-sm min-w-[980px]">
              <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Lid</th>
                  <th scope="col" className="px-3 py-3 font-semibold">O&apos;quvchi</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Kurs</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Guruh</th>
                  <th scope="col" className="px-3 py-3 font-semibold">O&apos;qituvchi</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Sinov sanasi</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Davomat</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Mas&apos;ul xodim</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Keyingi bog&apos;lanish</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Konversiya</th>
                  <th scope="col" className="px-4 py-3 font-semibold text-right">Amallar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {trials.map((t) => {
                  const isConverted = t.conversionState === 'CONVERTED';
                  const isRejected = t.conversionState === 'REJECTED';
                  const lostReasonText =
                    (t.lead.lostReasonId && reasonMap.get(t.lead.lostReasonId)) || t.lead.lostNote;

                  return (
                    <tr key={t.id} className="hover:bg-surface-2 transition-colors">
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-fg">{t.lead.fullName}</div>
                        <a
                          href={`tel:${t.lead.phone.replace(/[^\d+]/g, '')}`}
                          className="text-xs text-fg-2 hover:text-primary-ink inline-flex items-center gap-1 mt-0.5"
                        >
                          <Phone className="w-3 h-3 text-muted" aria-hidden />
                          {t.lead.phone}
                        </a>
                      </td>

                      <td className="px-3 py-3 align-top">
                        {t.student ? (
                          <div>
                            <Link
                              href={`/dashboard/students/${t.student.id}`}
                              className="font-medium text-primary-ink hover:underline"
                            >
                              {t.student.fullName}
                            </Link>
                            {t.student.studentCode && (
                              <div className="text-[11px] text-muted font-mono">{t.student.studentCode}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top text-fg-2">{t.courseName || '—'}</td>

                      <td className="px-3 py-3 align-top">
                        {t.group ? (
                          <div>
                            <Link
                              href={`/dashboard/groups/${t.group.id}`}
                              className="font-medium text-fg hover:text-primary-ink"
                            >
                              {t.group.name}
                            </Link>
                            <div className="text-[11px] text-muted">
                              {t.group.daysOfWeek} {t.group.startTime}–{t.group.endTime}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top text-fg-2">{t.teacher?.fullName || '—'}</td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="font-medium text-fg">{fmtTashkentDateTime(t.scheduledAt)}</div>
                        {t.branch && <div className="text-[11px] text-muted">{t.branch.name}</div>}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <Badge tone={ATTENDANCE_TONE[t.status] ?? 'neutral'}>
                          {TRIAL_STATUS_LABELS[t.status as TrialStatus] ?? t.status}
                        </Badge>
                        {t.resultNote && (
                          <p className="text-xs text-fg-2 mt-1 max-w-44 break-words">{t.resultNote}</p>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top text-fg-2">{t.responsible?.fullName || '—'}</td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        {t.followUpAt ? (
                          <div className="space-y-1">
                            <div className="text-xs text-fg flex items-center gap-1">
                              <AlarmClock className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden />
                              {fmtTashkentDateTime(t.followUpAt)}
                            </div>
                            {t.followUpUrgency === 'OVERDUE' && (
                              <Badge tone="danger">{FOLLOWUP_URGENCY_LABELS.OVERDUE}</Badge>
                            )}
                            {t.followUpUrgency === 'TODAY' && (
                              <Badge tone="warning">{FOLLOWUP_URGENCY_LABELS.TODAY}</Badge>
                            )}
                            {t.followUpNote && (
                              <div className="text-[11px] text-muted max-w-40 truncate" title={t.followUpNote}>
                                {t.followUpNote}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <Badge tone={CONVERSION_TONE[t.conversionState]}>
                          {CONVERSION_STATE_LABELS[t.conversionState]}
                        </Badge>
                        {isRejected && lostReasonText && (
                          <div className="text-[11px] text-danger-ink mt-1 max-w-40 break-words">
                            {lostReasonText}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {perms.edit && t.status !== 'CANCELLED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Check className="w-3.5 h-3.5" />}
                              onClick={() => setResultModal({ trial: t })}
                            >
                              Natija
                            </Button>
                          )}

                          {perms.convert && !isConverted && t.status !== 'CANCELLED' && (
                            <Button
                              size="sm"
                              variant="success"
                              icon={<GraduationCap className="w-3.5 h-3.5" />}
                              onClick={() => setConvertItem(t)}
                            >
                              Aylantirish
                            </Button>
                          )}

                          {perms.edit && t.status !== 'CANCELLED' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t.lead.fullName}: sinovni tahrirlash`}
                              icon={<Edit3 className="w-3.5 h-3.5" />}
                              onClick={() => setEditItem(t)}
                            />
                          )}

                          {perms.edit && !isConverted && !isRejected && t.status !== 'CANCELLED' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t.lead.fullName}: rad etish`}
                              icon={<XCircle className="w-3.5 h-3.5 text-danger-ink" />}
                              onClick={() => setRejectItem(t)}
                            />
                          )}

                          {perms.edit && isRejected && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busyId === t.id}
                              icon={<RotateCcw className="w-3.5 h-3.5" />}
                              onClick={() => void reopenLead(t)}
                            >
                              Qayta ochish
                            </Button>
                          )}

                          {perms.edit && t.status === 'SCHEDULED' && !isConverted && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t.lead.fullName}: sinovni bekor qilish`}
                              icon={<Ban className="w-3.5 h-3.5 text-muted" />}
                              onClick={() => setCancelItem(t)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && data && (
        <TrialFormModal
          mode="create"
          leads={data.leads}
          groups={data.groups}
          teachers={data.teachers}
          managers={data.managers}
          branches={data.branches}
          courses={data.courses}
          isAdmin={perms.isAdmin}
          onClose={() => setShowCreate(false)}
          onSaved={() => {
            setShowCreate(false);
            void load(tab, filters);
          }}
        />
      )}

      {editItem && data && (
        <TrialFormModal
          mode="edit"
          trial={editItem}
          groups={data.groups}
          teachers={data.teachers}
          managers={data.managers}
          branches={data.branches}
          courses={data.courses}
          isAdmin={perms.isAdmin}
          onClose={() => setEditItem(null)}
          onSaved={() => {
            setEditItem(null);
            void load(tab, filters);
          }}
        />
      )}

      {resultModal && (
        <TrialResultModal
          trial={resultModal.trial}
          initialStatus={resultModal.initial}
          onClose={() => setResultModal(null)}
          onSaved={() => {
            setResultModal(null);
            void load(tab, filters);
          }}
        />
      )}

      {convertItem && data && (
        <TrialConvertModal
          trial={convertItem}
          groups={data.groups}
          canEnrollGroup={perms.enrollGroup}
          onClose={() => setConvertItem(null)}
          onConverted={() => void load(tab, filters)}
        />
      )}

      {rejectItem && data && (
        <TrialRejectModal
          trial={rejectItem}
          reasons={data.reasons}
          onClose={() => setRejectItem(null)}
          onSaved={() => {
            setRejectItem(null);
            void load(tab, filters);
          }}
        />
      )}

      {cancelItem && (
        <TrialCancelModal
          trial={cancelItem}
          onClose={() => setCancelItem(null)}
          onSaved={() => {
            setCancelItem(null);
            void load(tab, filters);
          }}
        />
      )}
    </div>
  );
}
