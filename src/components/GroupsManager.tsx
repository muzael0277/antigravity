'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  CalendarDays,
  CircleCheck,
  Clock,
  Copy,
  GraduationCap,
  History,
  Hourglass,
  Loader2,
  Plus,
  Trash2,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import {
  CycleInputs,
  EMPTY_CYCLE,
  cycleFormFields,
  cycleSummary,
  cycleValuesOf,
  type CycleValues,
} from '@/components/BillingCycleFields';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import MoneyInput from '@/components/ui/MoneyInput';
import PriceConfirmDialog, { type PriceConfirm } from '@/components/PriceConfirmDialog';
import PriceHistoryModal from '@/components/PriceHistoryModal';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import {
  GROUP_STATUS_LABELS,
  effectiveSchedule,
  formatSchedule,
  occupancy,
  type WeeklySchedule,
} from '@/lib/group-schedule';
import ScheduleEditor from '@/components/groups/ScheduleEditor';
import GroupScheduleDialog, { type ScheduleDialogGroup } from '@/components/groups/GroupScheduleDialog';
import WaitlistDialog, { type WaitlistGroup } from '@/components/groups/WaitlistDialog';
import { PRICING_LABELS, type PricingType } from '@/lib/billing';
import { localDateString } from '@/lib/dates';
import { formatMoney } from '@/lib/money-input';
import {
  PRICE_SOURCE_HINTS,
  PRICE_SOURCE_LABELS,
  effectivePricingView,
  groupPriceHints,
  groupPriceIssue,
} from '@/lib/pricing-rules';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

const PRICING_OPTIONS = [
  { value: '', label: "Kurs bo'yicha" },
  { value: 'MONTHLY', label: PRICING_LABELS.MONTHLY },
  { value: 'PER_LESSON', label: PRICING_LABELS.PER_LESSON },
  { value: 'PACKAGE', label: PRICING_LABELS.PACKAGE },
];

/** Guruh formalari uchun kurs: nom va narx sozlamalari (meros narxni ko'rsatish uchun) */
interface CourseOption {
  id: string;
  name: string;
  monthlyFee: number;
  pricingType: PricingType;
  lessonPrice: number | null;
  packagePrice: number | null;
  packageLessons: number | null;
}

interface GroupRow {
  id: string;
  name: string;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  scheduleJson: unknown;
  startDate: string | null;
  endDate: string | null;
  capacity: number | null;
  assistantTeacherId: string | null;
  academicStatus: 'PLANNED' | 'ACTIVE' | 'GRADUATED';
  assistantTeacher?: { id: string; fullName: string } | null;
  _count?: { waitlist: number };
  isActive: boolean;
  pricingType: PricingType | null;
  price: number | null;
  packageLessons: number | null;
  billingCycle: string | null;
  cycleLength: number | null;
  billingDay: number | null;
  course: {
    id: string;
    name: string;
    monthlyFee: number;
    pricingType: PricingType;
    lessonPrice: number | null;
    packagePrice: number | null;
    packageLessons: number | null;
    billingCycle: string | null;
    cycleLength: number | null;
    billingDay: number | null;
  };
  teacher: { id: string; fullName: string };
  room: { id: string; name: string } | null;
  branch: { id: string; name: string };
  students: {
    id: string;
    student: { id: string; fullName: string; phone: string | null };
  }[];
}

interface OptionItem {
  id: string;
  name?: string;
  fullName?: string;
}

export default function GroupsManager({ canManage }: { canManage: boolean }) {
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [teachers, setTeachers] = useState<OptionItem[]>([]);
  const [rooms, setRooms] = useState<OptionItem[]>([]);
  const [branches, setBranches] = useState<OptionItem[]>([]);
  const [students, setStudents] = useState<OptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [archiving, setArchiving] = useState<GroupRow | null>(null);
  const [removing, setRemoving] = useState<GroupRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [leaving, setLeaving] = useState<{ group: GroupRow; studentId: string; name: string } | null>(null);
  const [transferring, setTransferring] = useState<{ group: GroupRow; studentId: string; name: string } | null>(
    null
  );
  const [priceConfirm, setPriceConfirm] = useState<PriceConfirm | null>(null);
  const [historyFor, setHistoryFor] = useState<GroupRow | null>(null);
  const [scheduleFor, setScheduleFor] = useState<GroupRow | null>(null);
  const [waitlistFor, setWaitlistFor] = useState<GroupRow | null>(null);
  const [duplicating, setDuplicating] = useState<GroupRow | null>(null);
  const [graduating, setGraduating] = useState<GroupRow | null>(null);
  // Guruh to'lgan bo'lsa: kutish ro'yxatiga qo'shishni taklif qilish
  const [fullPrompt, setFullPrompt] = useState<{ groupId: string; studentId: string; message: string } | null>(null);

  function replaceGroup(updated: GroupRow) {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }

  async function saveEdit(values: FormValues, confirmed = false): Promise<string | void> {
    if (!editing) return;
    const { ok, data, error } = await sendJson<{ group: GroupRow; needsConfirm?: boolean }>(
      `/api/groups/${editing.id}`,
      'PATCH',
      {
        ...values,
        roomId: values.roomId || null,
        pricingType: values.pricingType || null,
        price: values.price || null,
        packageLessons: values.pricingType === 'PACKAGE' ? values.packageLessons || null : null,
        priceChangeReason: values.priceChangeReason || undefined,
        confirmPriceWarning: confirmed || undefined,
      }
    );
    if (!ok) {
      // Shubhali narx: server to'xtatdi, foydalanuvchi aniq tasdiqlasa qayta yuboriladi
      if (data.needsConfirm) {
        setPriceConfirm({ message: error, retry: () => saveEdit(values, true) });
        return;
      }
      return error;
    }
    replaceGroup(data.group);
    setEditing(null);
  }

  async function confirmArchive() {
    if (!archiving) return;
    const { ok, data, error } = await sendJson<{ group: GroupRow }>(
      `/api/groups/${archiving.id}`,
      'PATCH',
      { isActive: !archiving.isActive }
    );
    if (!ok) return error;
    replaceGroup(data.group);
  }

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(`/api/groups/${removing.id}`, 'DELETE');
    if (!ok) return error;
    setGroups((prev) => prev.filter((g) => g.id !== removing.id));
  }
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');

  const [name, setName] = useState('');
  const [courseId, setCourseId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [schedule, setSchedule] = useState<WeeklySchedule>({
    1: { start: '14:00', end: '16:00' },
    3: { start: '14:00', end: '16:00' },
    5: { start: '14:00', end: '16:00' },
  });
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [capacity, setCapacity] = useState('');
  const [assistantTeacherId, setAssistantTeacherId] = useState('');
  const [newStatus, setNewStatus] = useState<'PLANNED' | 'ACTIVE'>('ACTIVE');
  const [pricingType, setPricingType] = useState('');
  const [price, setPrice] = useState('');
  const [packageLessons, setPackageLessons] = useState('');
  const [cycle, setCycle] = useState<CycleValues>(EMPTY_CYCLE);

  const [startDateByGroup, setStartDateByGroup] = useState<Record<string, string>>({});

  const [selectedStudentByGroup, setSelectedStudentByGroup] = useState<
    Record<string, string>
  >({});

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyGroups({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      setGroups(data.groups || []);
      setCourses(data.courses || []);
      setTeachers(data.teachers || []);
      setRooms(data.rooms || []);
      setBranches(data.branches || []);
      setStudents(data.students || []);

      if (data.courses?.[0]?.id) setCourseId((prev) => prev || data.courses[0].id);
      if (data.teachers?.[0]?.id) setTeacherId((prev) => prev || data.teachers[0].id);
      if (data.branches?.[0]?.id) setBranchId((prev) => prev || data.branches[0].id);
    }
    setLoading(false);
  }

  async function loadGroups() {
    applyGroups(await fetchJson('/api/groups'));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson('/api/groups').then((r) => {
      if (!ignore) applyGroups(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  /** Guruh yaratish. Shubhali narx bo'lsa server to'xtatadi; tasdiqlangach `confirmed` bilan qayta yuboriladi */
  async function createGroup(confirmed: boolean): Promise<string | void> {
    const { ok, data, error: err } = await sendJson<{ group: GroupRow; needsConfirm?: boolean }>(
      '/api/groups',
      'POST',
      {
        name,
        courseId,
        teacherId,
        branchId,
        roomId: roomId || null,
        schedule,
        startDate: startDate || null,
        endDate: endDate || null,
        capacity: capacity || null,
        assistantTeacherId: assistantTeacherId || null,
        academicStatus: newStatus,
        pricingType: pricingType || null,
        price: price || null,
        packageLessons: pricingType === 'PACKAGE' ? packageLessons || null : null,
        ...cycle,
        confirmPriceWarning: confirmed || undefined,
      }
    );
    if (!ok) {
      if (data.needsConfirm) {
        setPriceConfirm({ message: err, retry: () => createGroup(true) });
        return;
      }
      setError(err || 'Guruh yaratishda xatolik');
      return err;
    }
    setGroups((prev) => [data.group, ...prev]);
    setName('');
    setPrice('');
    setPackageLessons('');
    setCycle(EMPTY_CYCLE);
    setShowForm(false);
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    await createGroup(false);
    setSubmitting(false);
  }

  async function handleAddStudent(groupId: string) {
    const studentId = selectedStudentByGroup[groupId];
    if (!studentId) return;

    setActionError('');
    setFullPrompt(null);
    const { ok, data, error: err } = await sendJson<{ full?: boolean }>(`/api/groups/${groupId}/students`, 'POST', {
      studentId,
      startDate: startDateByGroup[groupId] || localDateString(),
    });
    if (ok) {
      setSelectedStudentByGroup((prev) => ({ ...prev, [groupId]: '' }));
      await loadGroups();
    } else if (data.full) {
      setFullPrompt({ groupId, studentId, message: err });
    } else {
      setActionError(err);
    }
  }

  async function addToWaitlist(groupId: string, studentId: string) {
    const { ok, error: err } = await sendJson(`/api/groups/${groupId}/waitlist`, 'POST', { studentId });
    if (!ok) {
      setActionError(err);
      return;
    }
    setFullPrompt(null);
    setSelectedStudentByGroup((prev) => ({ ...prev, [groupId]: '' }));
    await loadGroups();
  }

  async function handleDuplicate(values: FormValues) {
    if (!duplicating) return;
    const { ok, error: err } = await sendJson(`/api/groups/${duplicating.id}/duplicate`, 'POST', {
      name: values.name,
      teacherId: values.teacherId,
      startDate: values.startDate || undefined,
      endDate: values.endDate || undefined,
    });
    if (!ok) return err;
    setDuplicating(null);
    await loadGroups();
  }

  async function confirmGraduate() {
    if (!graduating) return;
    const { ok, error: err } = await sendJson(`/api/groups/${graduating.id}/graduate`, 'POST', {});
    if (!ok) return err;
    await loadGroups();
  }

  async function handleLeave(values: FormValues) {
    if (!leaving) return;
    const qs = new URLSearchParams({ studentId: leaving.studentId, lastDay: values.lastDay });
    const { ok, error: err } = await sendJson(`/api/groups/${leaving.group.id}/students?${qs}`, 'DELETE');
    if (!ok) return err;
    setLeaving(null);
    await loadGroups();
  }

  async function handleTransfer(values: FormValues) {
    if (!transferring) return;
    const { ok, error: err } = await sendJson(`/api/groups/${transferring.group.id}/students`, 'POST', {
      action: 'transfer',
      studentId: transferring.studentId,
      toGroupId: values.toGroupId,
      date: values.date,
    });
    if (!ok) return err;
    setTransferring(null);
    await loadGroups();
  }

  // Ochiq oynalar eng so'nggi ma'lumot bilan ishlaydi (qo'shilgach/chiqqach sonlar yangilanadi)
  const liveScheduleFor = scheduleFor ? (groups.find((g) => g.id === scheduleFor.id) ?? scheduleFor) : null;
  const liveWaitlistFor = waitlistFor ? (groups.find((g) => g.id === waitlistFor.id) ?? waitlistFor) : null;
  const archivedCount = groups.filter((g) => !g.isActive).length;
  const visibleGroups = groups.filter((g) => (showArchived ? true : g.isActive));
  // Tahrirlash formasi: narx o'zgarganda "sabab" maydoni ko'rinadi
  const editInitialPrice = editing?.price != null ? String(editing.price) : '';
  const editInitialType = editing?.pricingType || '';
  // Yangi guruh formasi: kursdan meros narx va shubhali narx haqida izoh (server bilan bir xil qoida)
  const newPriceHints = groupPriceHints(
    courses.find((c) => c.id === courseId),
    { pricingType, price }
  );

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageTitle
          icon={<GraduationCap />}
          title="Guruhlar va Dars jadvali"
          description={<>Guruhlarni boshqaring, dars vaqtini belgilang va o&apos;quvchilarni biriktiring.</>}
        />

        {canManage && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi guruh
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleCreateGroup}
          className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-fg">Yangi guruh ochish</h2>
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
              {error}
            </div>
          )}

          {courses.length === 0 || teachers.length === 0 ? (
            <div className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
              Guruh ochishdan oldin kamida bitta <strong>Kurs</strong> va bitta{' '}
              <strong>O&apos;qituvchi</strong> qo&apos;shilgan bo&apos;lishi kerak.
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Guruh nomi *
              </label>
              <input aria-label="Guruh nomi"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="GE-78"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Kurs *
              </label>
              <select aria-label="Kurs"
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                O&apos;qituvchi *
              </label>
              <select aria-label="O'qituvchi"
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Filial *
              </label>
              <select aria-label="Filial"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Xona
              </label>
              <select aria-label="Xona"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Tanlanmagan</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Yordamchi o&apos;qituvchi
              </label>
              <select aria-label="Yordamchi o'qituvchi"
                value={assistantTeacherId}
                onChange={(e) => setAssistantTeacherId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Yo&apos;q</option>
                {teachers
                  .filter((t) => t.id !== teacherId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Boshlanish sanasi
              </label>
              <input aria-label="Guruh boshlanish sanasi"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Tugash sanasi
              </label>
              <input aria-label="Guruh tugash sanasi"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Sig&apos;im (o&apos;quvchilar soni)
              </label>
              <input aria-label="Guruh sig'imi"
                type="number"
                min={1}
                max={500}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                placeholder="Cheklovsiz"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Akademik holat
              </label>
              <select aria-label="Akademik holat"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'PLANNED' | 'ACTIVE')}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="ACTIVE">{GROUP_STATUS_LABELS.ACTIVE}</option>
                <option value="PLANNED">{GROUP_STATUS_LABELS.PLANNED}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                To&apos;lov turi
              </label>
              <select aria-label="To'lov turi"
                value={pricingType}
                onChange={(e) => setPricingType(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {PRICING_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="group-price" className="block text-xs font-medium text-fg-2 mb-1">
                Guruh narxi (so&apos;m) — ixtiyoriy
              </label>
              <MoneyInput
                id="group-price"
                value={price}
                onChange={setPrice}
                placeholder="Bo'sh — kurs narxi"
                aria-describedby="group-price-help"
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              {newPriceHints.help && (
                <p id="group-price-help" className="mt-1 text-xs text-muted">
                  {newPriceHints.help}
                </p>
              )}
              {newPriceHints.warn && (
                <p role="status" className="mt-1 text-xs font-medium text-warning-ink">
                  {newPriceHints.warn.message}
                </p>
              )}
            </div>

            <CycleInputs value={cycle} onChange={setCycle} inheritLabel="Kursdagidek" idPrefix="new-group-cycle" />

            {pricingType === 'PACKAGE' && (
              <div>
                <label className="block text-xs font-medium text-fg-2 mb-1">
                  Paketdagi darslar
                </label>
                <input aria-label="Paketdagi darslar"
                  type="number"
                  min={1}
                  value={packageLessons}
                  onChange={(e) => setPackageLessons(e.target.value)}
                  placeholder="Bo'sh — kursdagidek"
                  className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-fg-2 mb-1.5">Dars kunlari va vaqti *</p>
            <ScheduleEditor value={schedule} onChange={setSchedule} idPrefix="new-group" />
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
              disabled={submitting || courses.length === 0 || teachers.length === 0}
              className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Guruh yaratish
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-48 rounded-2xl skeleton-shimmer" />
          <div className="h-48 rounded-2xl skeleton-shimmer" />
        </div>
      ) : visibleGroups.length === 0 ? (
        <EmptyState className="bg-surface border border-border rounded-2xl shadow-card" title={<>Hozircha guruhlar mavjud emas. Yangi guruh oching!</>} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleGroups.map((g) => (
            <div
              key={g.id}
              className={`bg-surface p-5 rounded-2xl border border-border shadow-sm space-y-4 ${
                g.isActive ? '' : 'opacity-70'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-primary-ink bg-primary-soft px-2.5 py-0.5 rounded-full">
                    {g.course.name}
                  </span>
                  {g.academicStatus === 'GRADUATED' ? (
                    <span className="ml-1.5 text-xs font-semibold text-success-ink bg-success-soft px-2.5 py-0.5 rounded-full">
                      {GROUP_STATUS_LABELS.GRADUATED}
                    </span>
                  ) : (
                    !g.isActive && (
                      <span className="ml-1.5 text-xs font-semibold text-fg-2 bg-surface-3 px-2.5 py-0.5 rounded-full">
                        Arxivda
                      </span>
                    )
                  )}
                  {g.academicStatus === 'PLANNED' && g.isActive && (
                    <span className="ml-1.5 text-xs font-semibold text-info-ink bg-info-soft px-2.5 py-0.5 rounded-full">
                      {GROUP_STATUS_LABELS.PLANNED}
                    </span>
                  )}
                  <h3 className="text-lg font-bold text-fg mt-1.5">
                    <Link href={`/dashboard/groups/${g.id}`} className="hover:text-primary-ink hover:underline">
                      {g.name}
                    </Link>
                  </h3>
                  <p className="text-xs text-muted">
                    O&apos;qituvchi: <strong>{g.teacher.fullName}</strong>
                    {g.assistantTeacher ? ` (yordamchi: ${g.assistantTeacher.fullName})` : ''} &bull;{' '}
                    {g.branch.name} {g.room ? `• ${g.room.name}` : ''}
                  </p>
                </div>
                <div className="text-xs text-fg-2 min-w-0 sm:text-right sm:max-w-[55%]">
                  <p className="font-semibold flex items-start gap-1 sm:justify-end">
                    <Clock className="w-3.5 h-3.5 text-primary-ink mt-px shrink-0" />
                    <span>{formatSchedule(effectiveSchedule(g))}</span>
                  </p>
                  {(g.startDate || g.endDate) && (
                    <p className="text-muted mt-0.5">
                      {g.startDate ?? '…'} — {g.endDate ?? '…'}
                    </p>
                  )}
                  {(() => {
                    const p = effectivePricingView(g.course, g);
                    const issue = groupPriceIssue(g.course, g);
                    return (
                      <>
                        <p className="text-muted mt-0.5">
                          {PRICING_LABELS[p.type]}: {formatMoney(p.price)} so&apos;m
                          {p.lessons ? ` / ${p.lessons} dars` : ''}
                          {cycleSummary(g.course, g) ? ` • ${cycleSummary(g.course, g)}` : ''}
                        </p>
                        <p className="mt-0.5">
                          <span
                            title={PRICE_SOURCE_HINTS[p.source]}
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              p.source === 'GROUP'
                                ? 'bg-warning-soft text-warning-ink'
                                : 'bg-surface-3 text-fg-2'
                            }`}
                          >
                            {PRICE_SOURCE_LABELS[p.source]}
                          </span>
                          {p.source === 'GROUP' && p.coursePrice > 0 && (
                            <span className="ml-1.5 text-[11px] text-muted">
                              kurs: {formatMoney(p.coursePrice)}
                            </span>
                          )}
                        </p>
                        {issue && (
                          <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-warning-ink sm:justify-end">
                            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                            <span>{issue.message}</span>
                          </p>
                        )}
                      </>
                    );
                  })()}
                  {canManage && (
                    <div className="mt-1 -ml-2 sm:ml-0 sm:-mr-2">
                      <RowActions onEdit={() => setEditing(g)} onDelete={() => setRemoving(g)}>
                        <IconButton label="Jadval va sig'im" onClick={() => setScheduleFor(g)}>
                          <CalendarDays className="w-4 h-4" />
                        </IconButton>
                        <IconButton label="Nusxalash" onClick={() => setDuplicating(g)}>
                          <Copy className="w-4 h-4" />
                        </IconButton>
                        {g.academicStatus !== 'GRADUATED' && (
                          <IconButton label="Guruhni bitirish" onClick={() => setGraduating(g)}>
                            <CircleCheck className="w-4 h-4" />
                          </IconButton>
                        )}
                        <IconButton
                          label="Narx tarixi"
                          onClick={() => setHistoryFor(g)}
                        >
                          <History className="w-4 h-4" />
                        </IconButton>
                        <IconButton
                          label={g.isActive ? 'Arxivlash' : 'Arxivdan chiqarish'}
                          onClick={() => setArchiving(g)}
                        >
                          {g.isActive ? (
                            <Archive className="w-4 h-4" />
                          ) : (
                            <ArchiveRestore className="w-4 h-4" />
                          )}
                        </IconButton>
                      </RowActions>
                    </div>
                  )}
                </div>
              </div>

              {(() => {
                const occ = occupancy(g.students.length, g.capacity);
                const waiting = g._count?.waitlist ?? 0;
                return (
                  <div className="space-y-1.5">
                    {occ.capacity !== null && (
                      <div>
                        <div className="flex items-center justify-between text-xs text-fg-2 mb-1">
                          <span>
                            Bandlik: {occ.count} / {occ.capacity} ({occ.percent}%)
                          </span>
                          <span className={occ.full ? 'font-semibold text-warning-ink' : 'text-muted'}>
                            {occ.full ? "To'lgan" : `${occ.free} ta bo'sh joy`}
                          </span>
                        </div>
                        <div
                          className="h-1.5 rounded-full bg-surface-3 overflow-hidden"
                          role="progressbar"
                          aria-label="Guruh bandligi"
                          aria-valuenow={occ.percent ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={`h-full rounded-full ${occ.full ? 'bg-warning' : 'bg-primary'}`}
                            style={{ width: `${occ.percent ?? 0}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {(waiting > 0 || occ.full) && (
                      <button
                        type="button"
                        onClick={() => setWaitlistFor(g)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-ink hover:underline cursor-pointer"
                      >
                        <Hourglass className="w-3.5 h-3.5" />
                        Kutish ro&apos;yxati ({waiting})
                      </button>
                    )}
                  </div>
                );
              })()}

              <div className="pt-3 border-t border-border-subtle">
                <p className="text-xs font-semibold text-fg-2 mb-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-primary-ink" />
                  O&apos;quvchilar ({g.students.length})
                </p>

                {g.students.length > 0 && (
                  <div className="space-y-1.5 mb-3 max-h-36 overflow-y-auto">
                    {g.students.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-xs bg-surface-2 px-3 py-1.5 rounded-lg"
                      >
                        {canManage ? (
                          <Link
                            href={`/dashboard/students/${item.student.id}`}
                            className="font-medium text-fg hover:text-primary-ink hover:underline"
                          >
                            {item.student.fullName}
                          </Link>
                        ) : (
                          <span className="font-medium text-fg">{item.student.fullName}</span>
                        )}
                        {canManage && (
                          <span className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setTransferring({ group: g, studentId: item.student.id, name: item.student.fullName })
                              }
                              className="text-muted hover:text-primary-ink cursor-pointer"
                              title="Boshqa guruhga ko'chirish"
                              aria-label="Boshqa guruhga ko'chirish"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setLeaving({ group: g, studentId: item.student.id, name: item.student.fullName })
                              }
                              className="text-danger-ink hover:text-danger-ink cursor-pointer"
                              title="Guruhdan chiqarish"
                              aria-label="Guruhdan chiqarish"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && students.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <select aria-label="Guruhga qo'shiladigan o'quvchi"
                      value={selectedStudentByGroup[g.id] || ''}
                      onChange={(e) =>
                        setSelectedStudentByGroup((prev) => ({
                          ...prev,
                          [g.id]: e.target.value,
                        }))
                      }
                      className="flex-1 px-3 py-1.5 rounded-xl border border-border text-xs bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="">O&apos;quvchi tanlang...</option>
                      {students
                        .filter((s) => !g.students.some((it) => it.student.id === s.id))
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                    </select>
                    <input
                      type="date"
                      value={startDateByGroup[g.id] || localDateString()}
                      onChange={(e) => setStartDateByGroup((prev) => ({ ...prev, [g.id]: e.target.value }))}
                      title="Boshlash sanasi (oylik narx shu kundan proporsional hisoblanadi)"
                      aria-label="Boshlash sanasi"
                      className="px-2.5 py-1.5 rounded-xl border border-border text-xs bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddStudent(g.id)}
                      className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Qo&apos;shish
                    </button>
                  </div>
                )}
                {fullPrompt?.groupId === g.id && (
                  <div role="alert" className="mt-2 p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-xs space-y-2">
                    <p>{fullPrompt.message}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => addToWaitlist(fullPrompt.groupId, fullPrompt.studentId)}
                        className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white font-medium cursor-pointer"
                      >
                        Kutish ro&apos;yxatiga qo&apos;shish
                      </button>
                      <button
                        type="button"
                        onClick={() => setFullPrompt(null)}
                        className="px-3 py-1.5 rounded-lg border border-border text-fg-2 cursor-pointer"
                      >
                        Yopish
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {archivedCount > 0 && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-sm font-medium text-muted hover:text-fg cursor-pointer"
          >
            {showArchived
              ? 'Arxivdagi guruhlarni yashirish'
              : `Arxivdagi guruhlarni ko'rsatish (${archivedCount})`}
          </button>
        </div>
      )}

      <FormModal
        open={!!editing}
        title="Guruhni tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={{
          name: editing?.name || '',
          courseId: editing?.course.id || '',
          teacherId: editing?.teacher.id || '',
          roomId: editing?.room?.id || '',
          pricingType: editInitialType,
          price: editInitialPrice,
          priceChangeReason: '',
          packageLessons: editing?.packageLessons != null ? String(editing.packageLessons) : '',
          ...cycleValuesOf(editing),
        }}
        fields={[
          { name: 'name', label: 'Guruh nomi', required: true, full: true },
          {
            name: 'courseId',
            label: 'Kurs',
            type: 'select',
            options: courses.map((c) => ({ value: c.id, label: c.name || '' })),
          },
          {
            name: 'teacherId',
            label: "O'qituvchi",
            type: 'select',
            options: [
              ...(editing && !teachers.some((t) => t.id === editing.teacher.id)
                ? [{ value: editing.teacher.id, label: editing.teacher.fullName }]
                : []),
              ...teachers.map((t) => ({ value: t.id, label: t.fullName || '' })),
            ],
          },
          {
            name: 'roomId',
            label: 'Xona',
            type: 'select',
            options: [
              { value: '', label: '— Xonasiz —' },
              ...rooms.map((r) => ({ value: r.id, label: r.name || '' })),
            ],
          },
          { name: 'pricingType', label: "To'lov turi", type: 'select', options: PRICING_OPTIONS },
          {
            name: 'price',
            label: "Guruh narxi (so'm) — ixtiyoriy",
            type: 'money',
            placeholder: "Bo'sh — kurs narxi",
            help: (v) => groupPriceHints(courses.find((c) => c.id === v.courseId), v).help,
            warn: (v) => groupPriceHints(courses.find((c) => c.id === v.courseId), v).warn?.message,
          },
          {
            name: 'priceChangeReason',
            label: "Narx o'zgarish sababi",
            full: true,
            placeholder: "Masalan: yangi o'quv yili narxi",
            hint: "Tarixda saqlanadi. Yangi narx faqat keyingi hisoblarga ta'sir qiladi.",
            showIf: (v) => v.price !== editInitialPrice || v.pricingType !== editInitialType,
          },
          {
            name: 'packageLessons',
            label: 'Paketdagi darslar',
            type: 'number',
            min: 1,
            placeholder: "Bo'sh — kursdagidek",
            showIf: (v) => v.pricingType === 'PACKAGE',
          },
          ...cycleFormFields('Kursdagidek'),
        ]}
      />
      <FormModal
        open={!!leaving}
        title="Guruhdan chiqarish"
        submitLabel="Chiqarish"
        onClose={() => setLeaving(null)}
        onSubmit={handleLeave}
        initial={{ lastDay: localDateString() }}
        fields={[
          {
            name: 'lastDay',
            label: `${leaving?.name || ''} — oxirgi dars kuni`,
            type: 'date',
            required: true,
            full: true,
            hint: "Shu kundan keyingi oldindan hisoblangan darslar uchun summa balansga qaytariladi.",
          },
        ]}
      />
      <FormModal
        open={!!transferring}
        title="Boshqa guruhga ko'chirish"
        submitLabel="Ko'chirish"
        onClose={() => setTransferring(null)}
        onSubmit={handleTransfer}
        initial={{ toGroupId: '', date: localDateString() }}
        fields={[
          {
            name: 'toGroupId',
            label: `${transferring?.name || ''} — yangi guruh`,
            type: 'select',
            required: true,
            full: true,
            options: [
              { value: '', label: 'Guruhni tanlang...' },
              ...groups
                .filter(
                  (x) =>
                    x.isActive &&
                    x.id !== transferring?.group.id &&
                    !x.students.some((it) => it.student.id === transferring?.studentId)
                )
                .map((x) => ({ value: x.id, label: `${x.name} (${x.course.name})` })),
            ],
          },
          {
            name: 'date',
            label: 'Yangi guruhdagi birinchi kun',
            type: 'date',
            required: true,
            full: true,
            hint: "Eski guruhda bir kun oldingacha hisoblanadi, qolgani balansga qaytadi.",
          },
        ]}
      />
      <ConfirmDialog
        open={!!archiving}
        title={archiving?.isActive ? 'Guruhni arxivlash' : 'Arxivdan chiqarish'}
        confirmLabel={archiving?.isActive ? 'Arxivlash' : 'Faollashtirish'}
        danger={false}
        onClose={() => setArchiving(null)}
        onConfirm={confirmArchive}
        message={
          archiving?.isActive ? (
            <>
              <b className="text-fg">{archiving.name}</b> guruhi arxivga o&apos;tadi.
              Davomat, baholar va vazifalar saqlanib qoladi.
            </>
          ) : (
            <>
              <b className="text-fg">{archiving?.name}</b> guruhi qayta faol bo&apos;ladi.
            </>
          )
        }
      />
      <ConfirmDialog
        open={!!removing}
        title="Guruhni o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          <>
            <b className="text-fg">{removing?.name}</b> guruhi butunlay o&apos;chiriladi:
            barcha davomat, baholar va vazifalar ham o&apos;chadi. Ma&apos;lumotlarni saqlash
            uchun o&apos;rniga <b>arxivlash</b>ni tanlang.
          </>
        }
      />
      <FormModal
        open={!!duplicating}
        title={`Guruhni nusxalash — ${duplicating?.name ?? ''}`}
        submitLabel="Nusxa yaratish"
        onClose={() => setDuplicating(null)}
        onSubmit={handleDuplicate}
        initial={{
          name: duplicating ? `${duplicating.name} (nusxa)` : '',
          teacherId: duplicating?.teacher.id || '',
          startDate: '',
          endDate: '',
        }}
        fields={[
          { name: 'name', label: 'Yangi guruh nomi', required: true, full: true },
          {
            name: 'teacherId',
            label: "O'qituvchi",
            type: 'select',
            options: teachers.map((t) => ({ value: t.id, label: t.fullName || '' })),
          },
          { name: 'startDate', label: 'Boshlanish sanasi', type: 'date' },
          {
            name: 'endDate',
            label: 'Tugash sanasi',
            type: 'date',
            hint: "Jadval, kurs, narx va sig'im ko'chiriladi; o'quvchilar, to'lovlar va davomat ko'chirilmaydi. Eski guruh hali faol bo'lsa, o'qituvchi/vaqt to'qnashmasligi uchun sanalarni boshqacha qo'ying.",
          },
        ]}
      />
      <ConfirmDialog
        open={!!graduating}
        title="Guruhni bitirish"
        confirmLabel="Bitirish"
        danger={false}
        onClose={() => setGraduating(null)}
        onConfirm={confirmGraduate}
        message={
          <>
            <b className="text-fg">{graduating?.name}</b> guruhi yakunlanadi va arxivga o&apos;tadi: yangi hisoblar
            to&apos;xtaydi. O&apos;quvchilar ro&apos;yxati, davomat va barcha moliyaviy tarix saqlanadi.
          </>
        }
      />
      <GroupScheduleDialog
        group={
          liveScheduleFor
            ? ({
                id: liveScheduleFor.id,
                name: liveScheduleFor.name,
                teacherId: liveScheduleFor.teacher.id,
                schedule: effectiveSchedule(liveScheduleFor),
                startDate: liveScheduleFor.startDate,
                endDate: liveScheduleFor.endDate,
                capacity: liveScheduleFor.capacity,
                assistantTeacherId: liveScheduleFor.assistantTeacherId,
                academicStatus: liveScheduleFor.academicStatus,
                memberCount: liveScheduleFor.students.length,
              } satisfies ScheduleDialogGroup)
            : null
        }
        teachers={teachers}
        onClose={() => setScheduleFor(null)}
        onSaved={loadGroups}
      />
      <WaitlistDialog
        group={
          liveWaitlistFor
            ? ({
                id: liveWaitlistFor.id,
                name: liveWaitlistFor.name,
                memberCount: liveWaitlistFor.students.length,
                capacity: liveWaitlistFor.capacity,
                memberIds: liveWaitlistFor.students.map((m) => m.student.id),
              } satisfies WaitlistGroup)
            : null
        }
        students={students}
        canManage={canManage}
        onClose={() => setWaitlistFor(null)}
        onChanged={loadGroups}
      />
      <PriceConfirmDialog confirm={priceConfirm} onClose={() => setPriceConfirm(null)} />
      <PriceHistoryModal
        entityType="GROUP"
        entityId={historyFor?.id ?? null}
        name={historyFor?.name ?? ''}
        onClose={() => setHistoryFor(null)}
      />
    </div>
  );
}
