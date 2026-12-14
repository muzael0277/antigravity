'use client';

import { useEffect, useState } from 'react';
import { BookOpen, DoorOpen, Loader2, Plus } from 'lucide-react';
import { sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions from '@/components/ui/RowActions';
import { PRICING_LABELS, type PricingType } from '@/lib/billing';

const PRICING_OPTIONS = (['MONTHLY', 'PER_LESSON', 'PACKAGE'] as const).map((v) => ({
  value: v,
  label: PRICING_LABELS[v],
}));

function coursePriceLabel(c: CourseRow): string {
  const fmt = (n: number | null) => (n ?? 0).toLocaleString('ru-RU');
  if (c.pricingType === 'PER_LESSON') return `${fmt(c.lessonPrice)} so'm / dars`;
  if (c.pricingType === 'PACKAGE') return `${fmt(c.packagePrice)} so'm / ${c.packageLessons ?? 0} dars`;
  return `${fmt(c.monthlyFee)} so'm / oy`;
}

interface CourseRow {
  id: string;
  name: string;
  description: string | null;
  monthlyFee: number;
  durationMonths: number;
  pricingType: PricingType;
  lessonPrice: number | null;
  packagePrice: number | null;
  packageLessons: number | null;
  _count: { groups: number };
}

interface RoomRow {
  id: string;
  name: string;
  capacity: number;
  branch: { id: string; name: string };
}

interface BranchOption {
  id: string;
  name: string;
}

export default function CoursesRoomsManager() {
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [editCourse, setEditCourse] = useState<CourseRow | null>(null);
  const [removeCourse, setRemoveCourse] = useState<CourseRow | null>(null);
  const [editRoom, setEditRoom] = useState<RoomRow | null>(null);
  const [removeRoom, setRemoveRoom] = useState<RoomRow | null>(null);

  async function saveCourse(values: FormValues) {
    if (!editCourse) return;
    const { ok, data, error } = await sendJson<{ course: CourseRow }>('/api/courses', 'PATCH', {
      id: editCourse.id,
      ...values,
    });
    if (!ok) return error;
    setCourses((prev) => prev.map((c) => (c.id === data.course.id ? data.course : c)));
    setEditCourse(null);
  }

  async function confirmRemoveCourse() {
    if (!removeCourse) return;
    const { ok, error } = await sendJson(`/api/courses?id=${removeCourse.id}`, 'DELETE');
    if (!ok) return error;
    setCourses((prev) => prev.filter((c) => c.id !== removeCourse.id));
  }

  async function saveRoom(values: FormValues) {
    if (!editRoom) return;
    const { ok, data, error } = await sendJson<{ room: RoomRow }>('/api/rooms', 'PATCH', {
      id: editRoom.id,
      ...values,
    });
    if (!ok) return error;
    setRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    setEditRoom(null);
  }

  async function confirmRemoveRoom() {
    if (!removeRoom) return;
    const { ok, error } = await sendJson(`/api/rooms?id=${removeRoom.id}`, 'DELETE');
    if (!ok) return error;
    setRooms((prev) => prev.filter((r) => r.id !== removeRoom.id));
  }

  const [courseName, setCourseName] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('');
  const [durationMonths, setDurationMonths] = useState('');
  const [pricingType, setPricingType] = useState<PricingType>('MONTHLY');
  const [lessonPrice, setLessonPrice] = useState('');
  const [packagePrice, setPackagePrice] = useState('');
  const [packageLessons, setPackageLessons] = useState('');
  const [courseError, setCourseError] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);

  const [roomName, setRoomName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [branchId, setBranchId] = useState('');
  const [savingRoom, setSavingRoom] = useState(false);

  useEffect(() => {
    async function loadAll() {
      setLoading(true);
      try {
        const [cRes, rRes, bRes] = await Promise.all([
          fetch('/api/courses'),
          fetch('/api/rooms'),
          fetch('/api/branches'),
        ]);
        const [cData, rData, bData] = await Promise.all([
          cRes.json(),
          rRes.json(),
          bRes.json(),
        ]);
        if (cRes.ok) setCourses(cData.courses || []);
        if (rRes.ok) setRooms(rData.rooms || []);
        if (bRes.ok) {
          setBranches(bData.branches || []);
          if (bData.branches?.[0]?.id) setBranchId(bData.branches[0].id);
        }
      } finally {
        setLoading(false);
      }
    }
    loadAll();
  }, []);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setSavingCourse(true);
    setCourseError('');
    try {
      const res = await fetch('/api/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: courseName,
          monthlyFee: Number(monthlyFee || 0),
          durationMonths: Number(durationMonths),
          branchId: branchId || null,
          pricingType,
          lessonPrice: lessonPrice || null,
          packagePrice: packagePrice || null,
          packageLessons: packageLessons || null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCourses((prev) => [data.course, ...prev]);
        setCourseName('');
      } else {
        setCourseError(data.error || "Kursni saqlab bo'lmadi");
      }
    } catch {
      setCourseError('Server bilan aloqa uzildi');
    } finally {
      setSavingCourse(false);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setSavingRoom(true);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roomName,
          capacity: Number(capacity),
          branchId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setRooms((prev) => [...prev, data.room]);
        setRoomName('');
      }
    } finally {
      setSavingRoom(false);
    }
  }

  return (
    <div className="space-y-8 animate-fade-in-up">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Kurslar va Xonalar</h1>
        <p className="text-sm text-slate-500 mt-1">
          O&apos;quv yo&apos;nalishlari, oylik narxlar va dars o&apos;tiladigan xonalarni sozlang.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kurslar bo'limi */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-600" />
            Kurslar
          </h2>

          <form onSubmit={handleCreateCourse} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Kurs nomi (IELTS)"
              className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <select
              value={pricingType}
              onChange={(e) => setPricingType(e.target.value as PricingType)}
              aria-label="To'lov turi"
              className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none focus:border-blue-500"
            >
              {PRICING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {pricingType === 'PER_LESSON' && (
              <input
                type="number"
                required
                min={1}
                value={lessonPrice}
                onChange={(e) => setLessonPrice(e.target.value)}
                placeholder="Bitta dars narxi (so'm)"
                className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
              />
            )}
            {pricingType === 'PACKAGE' && (
              <>
                <input
                  type="number"
                  required
                  min={1}
                  value={packagePrice}
                  onChange={(e) => setPackagePrice(e.target.value)}
                  placeholder="Paket narxi (so'm)"
                  className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={packageLessons}
                  onChange={(e) => setPackageLessons(e.target.value)}
                  placeholder="Darslar soni"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
                />
              </>
            )}
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required={pricingType === 'MONTHLY'}
              min={0}
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(e.target.value)}
              placeholder="Oylik narx (so'm)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1}
              value={durationMonths}
              onChange={(e) => setDurationMonths(e.target.value)}
              placeholder="Oy"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={savingCourse}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingCourse ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Qo&apos;shish
            </button>
          </form>
          {courseError && (
            <p role="alert" className="text-sm text-red-600">
              {courseError}
            </p>
          )}

          {loading ? (
            <div className="space-y-2">
              <div className="h-12 rounded-xl skeleton-shimmer" />
              <div className="h-12 rounded-xl skeleton-shimmer" />
            </div>
          ) : courses.length === 0 ? (
            <p className="text-sm text-slate-400">Hozircha kurslar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {courses.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 text-sm truncate">{c.name}</p>
                    <p className="text-xs text-slate-500">
                      {c.durationMonths} oy &bull; {c._count.groups} ta guruh
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-blue-600 whitespace-nowrap text-right">
                      {coursePriceLabel(c)}
                      <span className="block text-[11px] font-medium text-slate-400">
                        {PRICING_LABELS[c.pricingType]}
                      </span>
                    </span>
                    <RowActions
                      onEdit={() => setEditCourse(c)}
                      onDelete={() => setRemoveCourse(c)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Xonalar bo'limi */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <DoorOpen className="w-5 h-5 text-indigo-600" />
            Xonalar
          </h2>

          <form onSubmit={handleCreateRoom} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="Xona (101-xona)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <input
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Sig'imi"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none focus:border-blue-500"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={savingRoom}
              className="sm:col-span-3 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingRoom ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Xona qo&apos;shish
            </button>
          </form>

          {loading ? (
            <div className="space-y-2">
              <div className="h-12 rounded-xl skeleton-shimmer" />
              <div className="h-12 rounded-xl skeleton-shimmer" />
            </div>
          ) : rooms.length === 0 ? (
            <p className="text-sm text-slate-400">Hozircha xonalar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {rooms.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 text-sm truncate">{r.name}</p>
                    <p className="text-xs text-slate-500">{r.branch.name}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 whitespace-nowrap">
                      {r.capacity} o&apos;rin
                    </span>
                    <RowActions onEdit={() => setEditRoom(r)} onDelete={() => setRemoveRoom(r)} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <FormModal
        open={!!editCourse}
        title="Kursni tahrirlash"
        onClose={() => setEditCourse(null)}
        onSubmit={saveCourse}
        initial={{
          name: editCourse?.name || '',
          monthlyFee: String(editCourse?.monthlyFee ?? ''),
          durationMonths: String(editCourse?.durationMonths ?? ''),
          description: editCourse?.description || '',
          pricingType: editCourse?.pricingType || 'MONTHLY',
          lessonPrice: editCourse?.lessonPrice != null ? String(editCourse.lessonPrice) : '',
          packagePrice: editCourse?.packagePrice != null ? String(editCourse.packagePrice) : '',
          packageLessons: editCourse?.packageLessons != null ? String(editCourse.packageLessons) : '',
        }}
        fields={[
          { name: 'name', label: 'Kurs nomi', required: true, full: true },
          { name: 'pricingType', label: "To'lov turi", type: 'select', options: PRICING_OPTIONS },
          { name: 'monthlyFee', label: "Oylik narx (so'm)", type: 'number', required: true, min: 0 },
          {
            name: 'lessonPrice',
            label: "Bitta dars narxi (so'm)",
            type: 'number',
            min: 1,
            showIf: (v) => v.pricingType === 'PER_LESSON',
          },
          {
            name: 'packagePrice',
            label: "Paket narxi (so'm)",
            type: 'number',
            min: 1,
            showIf: (v) => v.pricingType === 'PACKAGE',
          },
          {
            name: 'packageLessons',
            label: 'Paketdagi darslar soni',
            type: 'number',
            min: 1,
            showIf: (v) => v.pricingType === 'PACKAGE',
          },
          { name: 'durationMonths', label: 'Davomiyligi (oy)', type: 'number', required: true, min: 1 },
          { name: 'description', label: 'Tavsif', type: 'textarea' },
        ]}
      />
      <ConfirmDialog
        open={!!removeCourse}
        title="Kursni o'chirish"
        onClose={() => setRemoveCourse(null)}
        onConfirm={confirmRemoveCourse}
        message={
          <>
            <b className="text-slate-900">{removeCourse?.name}</b> kursi o&apos;chiriladi. Kursda
            guruhlar bo&apos;lsa, avval ularni o&apos;chirish kerak.
          </>
        }
      />
      <FormModal
        open={!!editRoom}
        title="Xonani tahrirlash"
        onClose={() => setEditRoom(null)}
        onSubmit={saveRoom}
        initial={{ name: editRoom?.name || '', capacity: String(editRoom?.capacity ?? '') }}
        fields={[
          { name: 'name', label: 'Xona nomi', required: true },
          { name: 'capacity', label: "Sig'imi (o'rin)", type: 'number', required: true, min: 1 },
        ]}
      />
      <ConfirmDialog
        open={!!removeRoom}
        title="Xonani o'chirish"
        onClose={() => setRemoveRoom(null)}
        onConfirm={confirmRemoveRoom}
        message={
          <>
            <b className="text-slate-900">{removeRoom?.name}</b> o&apos;chiriladi. Shu xonadagi
            guruhlar xonasiz qoladi.
          </>
        }
      />
    </div>
  );
}
