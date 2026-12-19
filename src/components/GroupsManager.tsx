'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Clock,
  GraduationCap,
  History,
  Loader2,
  Plus,
  Trash2,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import MoneyInput from '@/components/ui/MoneyInput';
import PriceConfirmDialog, { type PriceConfirm } from '@/components/PriceConfirmDialog';
import PriceHistoryModal from '@/components/PriceHistoryModal';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import { DAY_OPTIONS } from '@/lib/schedule';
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
  isActive: boolean;
  pricingType: PricingType | null;
  price: number | null;
  packageLessons: number | null;
  course: {
    id: string;
    name: string;
    monthlyFee: number;
    pricingType: PricingType;
    lessonPrice: number | null;
    packagePrice: number | null;
    packageLessons: number | null;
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
  const [daysOfWeek, setDaysOfWeek] = useState('Du-Chor-Ju');
  const [startTime, setStartTime] = useState('14:00');
  const [endTime, setEndTime] = useState('16:00');
  const [pricingType, setPricingType] = useState('');
  const [price, setPrice] = useState('');
  const [packageLessons, setPackageLessons] = useState('');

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
        daysOfWeek,
        startTime,
        endTime,
        pricingType: pricingType || null,
        price: price || null,
        packageLessons: pricingType === 'PACKAGE' ? packageLessons || null : null,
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
    const { ok, error: err } = await sendJson(`/api/groups/${groupId}/students`, 'POST', {
      studentId,
      startDate: startDateByGroup[groupId] || localDateString(),
    });
    if (ok) {
      setSelectedStudentByGroup((prev) => ({ ...prev, [groupId]: '' }));
      await loadGroups();
    } else {
      setActionError(err);
    }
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
                Dars kunlari *
              </label>
              <select aria-label="Dars kunlari"
                value={daysOfWeek}
                onChange={(e) => setDaysOfWeek(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                {DAY_OPTIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Boshlanish vaqti
              </label>
              <input aria-label="Boshlanish vaqti"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Tugash vaqti
              </label>
              <input aria-label="Tugash vaqti"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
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
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-primary-ink bg-primary-soft px-2.5 py-0.5 rounded-full">
                    {g.course.name}
                  </span>
                  {!g.isActive && (
                    <span className="ml-1.5 text-xs font-semibold text-fg-2 bg-surface-3 px-2.5 py-0.5 rounded-full">
                      Arxivda
                    </span>
                  )}
                  <h3 className="text-lg font-bold text-fg mt-1.5">{g.name}</h3>
                  <p className="text-xs text-muted">
                    O&apos;qituvchi: <strong>{g.teacher.fullName}</strong> &bull;{' '}
                    {g.branch.name} {g.room ? `• ${g.room.name}` : ''}
                  </p>
                </div>
                <div className="text-right text-xs text-fg-2 shrink-0">
                  <p className="font-semibold flex items-center justify-end gap-1">
                    <Clock className="w-3.5 h-3.5 text-primary-ink" />
                    {g.startTime} - {g.endTime}
                  </p>
                  <p className="text-muted mt-0.5">{g.daysOfWeek}</p>
                  {(() => {
                    const p = effectivePricingView(g.course, g);
                    const issue = groupPriceIssue(g.course, g);
                    return (
                      <>
                        <p className="text-muted mt-0.5">
                          {PRICING_LABELS[p.type]}: {formatMoney(p.price)} so&apos;m
                          {p.lessons ? ` / ${p.lessons} dars` : ''}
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
                          <p className="mt-1 flex items-start justify-end gap-1 text-[11px] font-medium text-warning-ink text-right">
                            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                            <span>{issue.message}</span>
                          </p>
                        )}
                      </>
                    );
                  })()}
                  {canManage && (
                    <div className="mt-1 -mr-2">
                      <RowActions onEdit={() => setEditing(g)} onDelete={() => setRemoving(g)}>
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
          daysOfWeek: editing?.daysOfWeek || '',
          startTime: editing?.startTime || '',
          endTime: editing?.endTime || '',
          pricingType: editInitialType,
          price: editInitialPrice,
          priceChangeReason: '',
          packageLessons: editing?.packageLessons != null ? String(editing.packageLessons) : '',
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
          {
            name: 'daysOfWeek',
            label: 'Dars kunlari',
            type: 'select',
            required: true,
            options: [
              ...DAY_OPTIONS,
              ...(editing && !DAY_OPTIONS.some((d) => d.value === editing.daysOfWeek)
                ? [{ value: editing.daysOfWeek, label: editing.daysOfWeek }]
                : []),
            ],
          },
          { name: 'startTime', label: 'Boshlanish', type: 'time', required: true },
          { name: 'endTime', label: 'Tugash', type: 'time', required: true },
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
