'use client';

import { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Clock,
  GraduationCap,
  Loader2,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import { DAY_OPTIONS } from '@/lib/schedule';

interface GroupRow {
  id: string;
  name: string;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
  course: { id: string; name: string; monthlyFee: number };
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
  const [courses, setCourses] = useState<OptionItem[]>([]);
  const [teachers, setTeachers] = useState<OptionItem[]>([]);
  const [rooms, setRooms] = useState<OptionItem[]>([]);
  const [branches, setBranches] = useState<OptionItem[]>([]);
  const [students, setStudents] = useState<OptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [archiving, setArchiving] = useState<GroupRow | null>(null);
  const [removing, setRemoving] = useState<GroupRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  function replaceGroup(updated: GroupRow) {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }

  async function saveEdit(values: FormValues) {
    if (!editing) return;
    const { ok, data, error } = await sendJson<{ group: GroupRow }>(
      `/api/groups/${editing.id}`,
      'PATCH',
      { ...values, roomId: values.roomId || null }
    );
    if (!ok) return error;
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

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          courseId,
          teacherId,
          branchId,
          roomId: roomId || null,
          daysOfWeek,
          startTime,
          endTime,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Guruh yaratishda xatolik');
        setSubmitting(false);
        return;
      }
      setGroups((prev) => [data.group, ...prev]);
      setName('');
      setShowForm(false);
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddStudent(groupId: string) {
    const studentId = selectedStudentByGroup[groupId];
    if (!studentId) return;

    setActionError('');
    const { ok, error: err } = await sendJson(`/api/groups/${groupId}/students`, 'POST', {
      studentId,
    });
    if (ok) {
      await loadGroups();
    } else {
      setActionError(err);
    }
  }

  async function handleRemoveStudent(groupId: string, studentId: string) {
    setActionError('');
    const { ok, error: err } = await sendJson(
      `/api/groups/${groupId}/students?studentId=${studentId}`,
      'DELETE'
    );
    if (ok) {
      await loadGroups();
    } else {
      setActionError(err);
    }
  }

  const archivedCount = groups.filter((g) => !g.isActive).length;
  const visibleGroups = groups.filter((g) => (showArchived ? true : g.isActive));

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <GraduationCap className="w-6 h-6 text-blue-600" />
            Guruhlar va Dars jadvali
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Guruhlarni boshqaring, dars vaqtini belgilang va o&apos;quvchilarni biriktiring.
          </p>
        </div>

        {canManage && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi guruh
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleCreateGroup}
          className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-slate-900">Yangi guruh ochish</h2>
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          {courses.length === 0 || teachers.length === 0 ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              Guruh ochishdan oldin kamida bitta <strong>Kurs</strong> va bitta{' '}
              <strong>O&apos;qituvchi</strong> qo&apos;shilgan bo&apos;lishi kerak.
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Guruh nomi *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="GE-78"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Kurs *
              </label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                O&apos;qituvchi *
              </label>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Filial *
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Xona
              </label>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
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
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Dars kunlari *
              </label>
              <select
                value={daysOfWeek}
                onChange={(e) => setDaysOfWeek(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {DAY_OPTIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Boshlanish vaqti
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tugash vaqti
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={submitting || courses.length === 0 || teachers.length === 0}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Guruh yaratish
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-48 rounded-2xl skeleton-shimmer" />
          <div className="h-48 rounded-2xl skeleton-shimmer" />
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
          Hozircha guruhlar mavjud emas. Yangi guruh oching!
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleGroups.map((g) => (
            <div
              key={g.id}
              className={`bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4 ${
                g.isActive ? '' : 'opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
                    {g.course.name}
                  </span>
                  {!g.isActive && (
                    <span className="ml-1.5 text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      Arxivda
                    </span>
                  )}
                  <h3 className="text-lg font-bold text-slate-900 mt-1.5">{g.name}</h3>
                  <p className="text-xs text-slate-500">
                    O&apos;qituvchi: <strong>{g.teacher.fullName}</strong> &bull;{' '}
                    {g.branch.name} {g.room ? `• ${g.room.name}` : ''}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-600 shrink-0">
                  <p className="font-semibold flex items-center justify-end gap-1">
                    <Clock className="w-3.5 h-3.5 text-indigo-600" />
                    {g.startTime} - {g.endTime}
                  </p>
                  <p className="text-slate-400 mt-0.5">{g.daysOfWeek}</p>
                  {canManage && (
                    <div className="mt-1 -mr-2">
                      <RowActions onEdit={() => setEditing(g)} onDelete={() => setRemoving(g)}>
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

              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-600" />
                  O&apos;quvchilar ({g.students.length})
                </p>

                {g.students.length > 0 && (
                  <div className="space-y-1.5 mb-3 max-h-36 overflow-y-auto">
                    {g.students.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-lg"
                      >
                        <span className="font-medium text-slate-800">
                          {item.student.fullName}
                        </span>
                        {canManage && (
                          <button
                            onClick={() => handleRemoveStudent(g.id, item.student.id)}
                            className="text-red-500 hover:text-red-700 cursor-pointer"
                            title="Guruhdan chiqarish"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && students.length > 0 && (
                  <div className="flex gap-2">
                    <select
                      value={selectedStudentByGroup[g.id] || ''}
                      onChange={(e) =>
                        setSelectedStudentByGroup((prev) => ({
                          ...prev,
                          [g.id]: e.target.value,
                        }))
                      }
                      className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white outline-none"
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
                    <button
                      type="button"
                      onClick={() => handleAddStudent(g.id)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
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
            className="text-sm font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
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
              <b className="text-slate-900">{archiving.name}</b> guruhi arxivga o&apos;tadi.
              Davomat, baholar va vazifalar saqlanib qoladi.
            </>
          ) : (
            <>
              <b className="text-slate-900">{archiving?.name}</b> guruhi qayta faol bo&apos;ladi.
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
            <b className="text-slate-900">{removing?.name}</b> guruhi butunlay o&apos;chiriladi:
            barcha davomat, baholar va vazifalar ham o&apos;chadi. Ma&apos;lumotlarni saqlash
            uchun o&apos;rniga <b>arxivlash</b>ni tanlang.
          </>
        }
      />
    </div>
  );
}
