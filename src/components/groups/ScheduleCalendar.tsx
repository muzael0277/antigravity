'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, CircleAlert, Plus } from 'lucide-react';
import Tabs from '@/components/ui/Tabs';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Field';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { fetchJson } from '@/lib/fetch-json';
import {
  WEEKDAY_NAMES,
  WEEKDAY_TOKENS,
  addDays,
  eachDate,
  isActiveOccurrence,
  weekdayOf,
  type CalendarView,
  type Conflict,
  type Occurrence,
} from '@/lib/group-schedule';
import LessonDialog, { type LessonDialogMode } from './LessonDialog';
import HolidaysDialog from './HolidaysDialog';

interface Named {
  id: string;
  name?: string;
  fullName?: string;
}
interface ScheduleData {
  from: string;
  to: string;
  occurrences: Occurrence[];
  conflicts: Conflict[];
  holidays: { id: string; date: string; name: string; branchId: string | null }[];
  branches: { id: string; name: string }[];
  rooms: { id: string; name: string; branchId: string }[];
  teachers: { id: string; fullName: string }[];
}

const VIEW_ITEMS: { value: CalendarView; label: string }[] = [
  { value: 'day', label: 'Kun' },
  { value: 'week', label: 'Hafta' },
  { value: 'month', label: 'Oy' },
];

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const dayNum = (ymd: string) => Number(ymd.slice(8, 10));
const monthLabel = (ymd: string) => `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;
const shortDate = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;

/** Siljish: kunlik ±1 kun, haftalik ±7 kun, oylik ±1 oy */
function shift(view: CalendarView, ymd: string, dir: 1 | -1): string {
  if (view === 'day') return addDays(ymd, dir);
  if (view === 'week') return addDays(ymd, 7 * dir);
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7)) - 1 + dir;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

function chipTone(o: Occurrence): string {
  if (o.status === 'CANCELLED') return 'bg-danger-soft text-danger-ink border-danger-line line-through';
  if (o.status === 'HOLIDAY') return 'bg-warning-soft text-warning-ink border-warning-line';
  if (o.status === 'MOVED') return 'bg-surface-3 text-muted border-border line-through';
  if (o.kind === 'EXTRA' || o.kind === 'MAKEUP') return 'bg-info-soft text-info-ink border-info-line';
  if (o.kind === 'RESCHEDULED') return 'bg-success-soft text-success-ink border-success-line';
  return 'bg-primary-soft text-primary-ink border-primary-line';
}

export default function ScheduleCalendar({ canManage, initialDate }: { canManage: boolean; initialDate: string }) {
  const [view, setView] = useState<CalendarView>('week');
  const [date, setDate] = useState(initialDate);
  const [branchId, setBranchId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data: ScheduleData | null; error: string } | null>(null);
  const [groups, setGroups] = useState<Named[]>([]);
  const [lesson, setLesson] = useState<LessonDialogMode | null>(null);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);

  const query = useMemo(() => {
    const qs = new URLSearchParams({ view, date });
    if (branchId) qs.set('branchId', branchId);
    if (teacherId) qs.set('teacherId', teacherId);
    if (roomId) qs.set('roomId', roomId);
    return qs.toString();
  }, [view, date, branchId, teacherId, roomId]);
  const key = `${query}#${reload}`;

  useEffect(() => {
    let ignore = false;
    fetchJson<ScheduleData & { error?: string }>(`/api/schedule?${query}`).then((r) => {
      if (ignore) return;
      setLoaded({ key, data: r.ok ? r.data : null, error: r.ok ? '' : r.data.error || "Jadvalni yuklab bo'lmadi" });
    });
    return () => {
      ignore = true;
    };
  }, [query, key]);

  // Qo'shimcha dars uchun guruhlar ro'yxati (faqat boshqaruvchi)
  useEffect(() => {
    if (!canManage) return;
    let ignore = false;
    fetchJson<{ groups?: { id: string; name: string; isActive: boolean }[] }>('/api/groups').then((r) => {
      if (!ignore && r.ok) setGroups((r.data.groups ?? []).filter((g) => g.isActive).map((g) => ({ id: g.id, name: g.name })));
    });
    return () => {
      ignore = true;
    };
  }, [canManage]);

  const loading = !loaded || loaded.key !== key;
  const data = loaded?.data ?? null;
  const teachers = data?.teachers ?? [];
  const rooms = data?.rooms ?? [];
  const visibleRooms = branchId ? rooms.filter((r) => r.branchId === branchId) : rooms;

  const byDate = useMemo(() => {
    const m = new Map<string, Occurrence[]>();
    for (const o of data?.occurrences ?? []) {
      const list = m.get(o.date) ?? [];
      list.push(o);
      m.set(o.date, list);
    }
    return m;
  }, [data]);
  const holidayByDate = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of data?.holidays ?? []) m.set(h.date, h.name);
    return m;
  }, [data]);

  const title =
    view === 'day'
      ? `${date} (${WEEKDAY_NAMES[weekdayOf(date)]})`
      : view === 'week' && data
        ? `${shortDate(data.from)} – ${shortDate(data.to)}.${data.to.slice(0, 4)}`
        : monthLabel(date);

  const days = data ? eachDate(data.from, data.to) : [];
  const conflictCount = data?.conflicts.length ?? 0;
  const teacherName = (id: string | null) => teachers.find((t) => t.id === id)?.fullName ?? '';
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? '';

  const chip = (o: Occurrence) => (
      <button
        key={`${o.groupId}-${o.date}-${o.start}-${o.kind}-${o.status}`}
        type="button"
        onClick={() => setLesson({ kind: 'lesson', occurrence: o })}
        className={`w-full text-left rounded-lg border px-2 py-1 text-[11px] leading-tight cursor-pointer hover:brightness-95 ${chipTone(o)}`}
        title={`${o.groupName} • ${teacherName(o.teacherId)} • ${roomName(o.roomId)}`}
      >
        <span className="font-semibold">
          {o.start}–{o.end}
        </span>{' '}
        {o.groupName}
        {o.replaced && <span className="ml-1 font-semibold">(o&apos;rinbosar)</span>}
        {view !== 'month' && (
          <span className="block opacity-80 truncate">
            {teacherName(o.teacherId)}
            {o.roomId ? ` • ${roomName(o.roomId)}` : ''}
          </span>
        )}
      </button>
    );

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PageTitle
          icon={<CalendarDays />}
          title="Dars jadvali"
          description={<>Kunlik, haftalik va oylik jadval; o&apos;qituvchi, xona va filial bo&apos;yicha.</>}
        />
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setHolidaysOpen(true)}>
              Bayramlar
            </Button>
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setLesson({ kind: 'extra', date })}>
              Qo&apos;shimcha dars
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs items={VIEW_ITEMS} value={view} onChange={setView} label="Jadval ko'rinishi" />
        <div className="flex items-center gap-1">
          <Button size="icon" variant="secondary" aria-label="Oldingi" onClick={() => setDate(shift(view, date, -1))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setDate(initialDate)}>
            Bugun
          </Button>
          <Button size="icon" variant="secondary" aria-label="Keyingi" onClick={() => setDate(shift(view, date, 1))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
        <Input
          type="date"
          aria-label="Sanani tanlash"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="!w-40 !py-1.5"
        />
        <h2 className="text-base font-bold text-fg">{title}</h2>
      </div>

      <div className="flex flex-wrap gap-2">
        <Select aria-label="Filial" value={branchId} onChange={(e) => { setBranchId(e.target.value); setRoomId(''); }} className="!w-44 !py-1.5">
          <option value="">Barcha filiallar</option>
          {(data?.branches ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <Select aria-label="O'qituvchi" value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className="!w-48 !py-1.5">
          <option value="">Barcha o&apos;qituvchilar</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </Select>
        <Select aria-label="Xona" value={roomId} onChange={(e) => setRoomId(e.target.value)} className="!w-40 !py-1.5">
          <option value="">Barcha xonalar</option>
          {visibleRooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </div>

      {loaded?.error && !loading && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {loaded.error}
        </div>
      )}

      {conflictCount > 0 && (
        <div className="rounded-xl border border-warning-line bg-warning-soft text-warning-ink p-3 text-sm">
          <button type="button" onClick={() => setShowConflicts((v) => !v)} className="flex items-center gap-2 font-semibold cursor-pointer">
            <CircleAlert className="w-4 h-4" aria-hidden />
            {conflictCount} ta to&apos;qnashuv topildi
            <span className="text-xs font-normal underline">{showConflicts ? 'Yashirish' : "Ko'rsatish"}</span>
          </button>
          {showConflicts && (
            <ul className="mt-2 space-y-1 text-xs">
              {data!.conflicts.slice(0, 30).map((c, i) => (
                <li key={i}>
                  {c.date}: {c.type === 'teacher' ? "o'qituvchi" : c.type === 'room' ? 'xona' : c.type === 'student' ? "o'quvchi" : 'guruh'} —{' '}
                  &quot;{c.a.groupName}&quot; ({c.a.start}–{c.a.end}) va &quot;{c.b.groupName}&quot; ({c.b.start}–{c.b.end})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loading ? (
        <div className="h-72 rounded-2xl skeleton-shimmer" />
      ) : !data ? null : view === 'day' ? (
        <div className="space-y-2">
          {holidayByDate.has(date) && <Badge tone="warning">Bayram: {holidayByDate.get(date)}</Badge>}
          {(byDate.get(date) ?? []).length === 0 ? (
            <EmptyState className="bg-surface border border-border rounded-2xl" title="Bu kunda dars yo'q" />
          ) : (
            <div className="grid gap-2">
              {(byDate.get(date) ?? []).map((o) => (
                chip(o)
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="relative overflow-x-auto">
          <div className={`grid gap-px bg-border rounded-2xl overflow-hidden border border-border ${view === 'week' ? 'min-w-[56rem]' : 'min-w-[44rem]'}`} style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <div key={d} className="bg-surface-2 px-2 py-1.5 text-xs font-semibold text-fg-2 text-center">
                {WEEKDAY_TOKENS[d]}
              </div>
            ))}
            {days.map((ymd) => {
              const list = byDate.get(ymd) ?? [];
              const inMonth = view !== 'month' || ymd.slice(0, 7) === date.slice(0, 7);
              const limit = view === 'month' ? 3 : 50;
              return (
                <div key={ymd} className={`bg-surface p-1.5 space-y-1 ${view === 'month' ? 'min-h-24' : 'min-h-40'} ${inMonth ? '' : 'opacity-50'}`}>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={`font-semibold ${ymd === initialDate ? 'text-primary-ink' : 'text-fg-2'}`}>
                      {view === 'month' ? dayNum(ymd) : shortDate(ymd)}
                    </span>
                    {holidayByDate.has(ymd) && (
                      <span className="text-warning-ink truncate max-w-[70%]" title={holidayByDate.get(ymd)}>
                        {holidayByDate.get(ymd)}
                      </span>
                    )}
                  </div>
                  {list.slice(0, limit).map((o) => (
                    chip(o)
                  ))}
                  {list.length > limit && (
                    <button
                      type="button"
                      className="text-[11px] font-medium text-primary-ink hover:underline cursor-pointer"
                      onClick={() => {
                        setDate(ymd);
                        setView('day');
                      }}
                    >
                      +{list.length - limit} ta yana
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data && data.occurrences.length > 0 && (
        <p className="text-xs text-muted">
          Jami: {data.occurrences.filter(isActiveOccurrence).length} ta dars
          {data.occurrences.some((o) => !isActiveOccurrence(o)) ? ` (+ ${data.occurrences.filter((o) => !isActiveOccurrence(o)).length} ta bekor/ko'chirilgan/bayram)` : ''}
        </p>
      )}

      <LessonDialog
        mode={lesson}
        groups={groups}
        teachers={teachers}
        rooms={rooms}
        canManage={canManage}
        onClose={() => setLesson(null)}
        onChanged={() => setReload((n) => n + 1)}
      />
      <HolidaysDialog
        open={holidaysOpen}
        branches={data?.branches ?? []}
        canManage={canManage}
        onClose={() => setHolidaysOpen(false)}
        onChanged={() => setReload((n) => n + 1)}
      />
    </div>
  );
}
