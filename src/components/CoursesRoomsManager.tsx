'use client';

import { useEffect, useState } from 'react';
import { BookOpen, DoorOpen, History, Loader2, Plus } from 'lucide-react';
import { sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import MoneyInput from '@/components/ui/MoneyInput';
import PriceConfirmDialog, { type PriceConfirm } from '@/components/PriceConfirmDialog';
import PriceHistoryModal from '@/components/PriceHistoryModal';
import RowActions, { IconButton } from '@/components/ui/RowActions';
import { PRICING_LABELS, type CoursePricing, type PricingType } from '@/lib/billing';
import { formatMoney } from '@/lib/money-input';
import { coursePriceWarnings, coursePricingSnapshot, diffPricing, type PriceField } from '@/lib/pricing-rules';
import { PageTitle } from '@/components/ui/PageHeader';
import {
  CycleInputs,
  EMPTY_CYCLE,
  cycleFormFields,
  cycleSummary,
  cycleValuesOf,
  type CycleValues,
} from '@/components/BillingCycleFields';

const PRICING_OPTIONS = (['MONTHLY', 'PER_LESSON', 'PACKAGE'] as const).map((v) => ({
  value: v,
  label: PRICING_LABELS[v],
}));

function coursePriceLabel(c: CourseRow): string {
  const fmt = (n: number | null) => formatMoney(n ?? 0);
  if (c.pricingType === 'PER_LESSON') return `${fmt(c.lessonPrice)} so'm / dars`;
  if (c.pricingType === 'PACKAGE') return `${fmt(c.packagePrice)} so'm / ${c.packageLessons ?? 0} dars`;
  return `${fmt(c.monthlyFee)} so'm / oy`;
}

/** Forma qiymatlaridan kurs narx sozlamasi (server bilan bir xil qoida uchun) */
function courseFromValues(v: Record<string, string>): CoursePricing {
  const num = (s: string | undefined) => (s ? Number(s) : null);
  return {
    pricingType: v.pricingType === 'PER_LESSON' || v.pricingType === 'PACKAGE' ? v.pricingType : 'MONTHLY',
    monthlyFee: Number(v.monthlyFee || 0),
    lessonPrice: num(v.lessonPrice),
    packagePrice: num(v.packagePrice),
    packageLessons: num(v.packageLessons),
  };
}

/** Narx maydoni uchun ogohlantirish matni. Maydon bo'sh bo'lsa (hali yozilmagan) ogohlantirilmaydi. */
function priceWarnFor(field: PriceField, v: Record<string, string>, prev: CoursePricing | null): string | null {
  if (!v[field]) return null;
  const w = coursePriceWarnings({ next: courseFromValues(v), prev }).find((x) => x.field === field);
  return w ? w.message : null;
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
  billingCycle: string | null;
  cycleLength: number | null;
  billingDay: number | null;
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
  const [priceConfirm, setPriceConfirm] = useState<PriceConfirm | null>(null);
  const [historyFor, setHistoryFor] = useState<CourseRow | null>(null);

  async function saveCourse(values: FormValues, confirmed = false): Promise<string | void> {
    if (!editCourse) return;
    const { ok, data, error } = await sendJson<{ course: CourseRow; needsConfirm?: boolean }>(
      '/api/courses',
      'PATCH',
      {
        id: editCourse.id,
        ...values,
        confirmPriceWarning: confirmed || undefined,
      }
    );
    if (!ok) {
      // Shubhali narx: server to'xtatdi, foydalanuvchi aniq tasdiqlasa qayta yuboriladi
      if (data.needsConfirm) {
        setPriceConfirm({ message: error, retry: () => saveCourse(values, true) });
        return;
      }
      return error;
    }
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
  const [cycle, setCycle] = useState<CycleValues>(EMPTY_CYCLE);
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

  /** Kurs yaratish. Shubhali narx bo'lsa server to'xtatadi; tasdiqlangach `confirmed` bilan qayta yuboriladi */
  async function createCourse(confirmed: boolean): Promise<string | void> {
    const { ok, data, error } = await sendJson<{ course: CourseRow; needsConfirm?: boolean }>(
      '/api/courses',
      'POST',
      {
        name: courseName,
        monthlyFee: Number(monthlyFee || 0),
        durationMonths: Number(durationMonths),
        branchId: branchId || null,
        pricingType,
        lessonPrice: lessonPrice || null,
        packagePrice: packagePrice || null,
        packageLessons: packageLessons || null,
        ...cycle,
        confirmPriceWarning: confirmed || undefined,
      }
    );
    if (!ok) {
      if (data.needsConfirm) {
        setPriceConfirm({ message: error, retry: () => createCourse(true) });
        return;
      }
      setCourseError(error || "Kursni saqlab bo'lmadi");
      return error;
    }
    setCourses((prev) => [data.course, ...prev]);
    setCourseName('');
    setCycle(EMPTY_CYCLE);
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setSavingCourse(true);
    setCourseError('');
    await createCourse(false);
    setSavingCourse(false);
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

  // Yangi kurs formasi: kiritilgan narx shubhali bo'lsa (masalan, "260" ← 260 000) darhol ogohlantiradi
  const createWarn = priceWarnFor(
    pricingType === 'PER_LESSON' ? 'lessonPrice' : pricingType === 'PACKAGE' ? 'packagePrice' : 'monthlyFee',
    { pricingType, monthlyFee, lessonPrice, packagePrice, packageLessons },
    null
  );

  return (
    <div className="space-y-8 animate-fade-in-up">
      <PageTitle
        icon={<BookOpen />}
        title="Kurslar va Xonalar"
        description={<>O&apos;quv yo&apos;nalishlari, oylik narxlar va dars o&apos;tiladigan xonalarni sozlang.</>}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kurslar bo'limi */}
        <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-5">
          <h2 className="text-lg font-bold text-fg flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary-ink" />
            Kurslar
          </h2>

          <form onSubmit={handleCreateCourse} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input aria-label="Kurs nomi (IELTS)"
              type="text"
              required
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Kurs nomi (IELTS)"
              className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <select
              value={pricingType}
              onChange={(e) => setPricingType(e.target.value as PricingType)}
              aria-label="To'lov turi"
              className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {PRICING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <CycleInputs value={cycle} onChange={setCycle} inheritLabel="Kalendar oy (har oy)" idPrefix="new-course" />
            </div>
            {pricingType === 'PER_LESSON' && (
              <MoneyInput
                aria-label="Bitta dars narxi (so'm)"
                required
                value={lessonPrice}
                onChange={setLessonPrice}
                placeholder="Bitta dars narxi (so'm)"
                className="sm:col-span-3 px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            )}
            {pricingType === 'PACKAGE' && (
              <>
                <MoneyInput
                  aria-label="Paket narxi (so'm)"
                  required
                  value={packagePrice}
                  onChange={setPackagePrice}
                  placeholder="Paket narxi (so'm)"
                  className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <input aria-label="Darslar soni"
                  type="number"
                  required
                  min={1}
                  value={packageLessons}
                  onChange={(e) => setPackageLessons(e.target.value)}
                  placeholder="Darslar soni"
                  className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </>
            )}
            <MoneyInput
              aria-label="Oylik narx (so'm)"
              required={pricingType === 'MONTHLY'}
              value={monthlyFee}
              onChange={setMonthlyFee}
              placeholder="Oylik narx (so'm)"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <input aria-label="Oy"
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1}
              value={durationMonths}
              onChange={(e) => setDurationMonths(e.target.value)}
              placeholder="Oy"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="submit"
              disabled={savingCourse}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingCourse ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Qo&apos;shish
            </button>
          </form>
          {createWarn && (
            <p role="status" className="text-xs font-medium text-warning-ink">
              {createWarn}
            </p>
          )}
          {courseError && (
            <p role="alert" className="text-sm text-danger-ink">
              {courseError}
            </p>
          )}

          {loading ? (
            <div className="space-y-2">
              <div className="h-12 rounded-xl skeleton-shimmer" />
              <div className="h-12 rounded-xl skeleton-shimmer" />
            </div>
          ) : courses.length === 0 ? (
            <p className="text-sm text-muted">Hozircha kurslar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-border-subtle">
              {courses.map((c) => (
                <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                    <p className="font-semibold text-fg text-sm truncate">{c.name}</p>
                    <p className="text-xs text-muted">
                      {c.durationMonths} oy &bull; {c._count.groups} ta guruh
                      {cycleSummary(c, null) ? ` • ${cycleSummary(c, null)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 shrink-0 basis-full sm:basis-auto">
                    <span className="text-sm font-bold text-primary-ink whitespace-nowrap text-right">
                      {coursePriceLabel(c)}
                      <span className="block text-[11px] font-medium text-muted">
                        {PRICING_LABELS[c.pricingType]}
                      </span>
                    </span>
                    <RowActions onEdit={() => setEditCourse(c)} onDelete={() => setRemoveCourse(c)}>
                      <IconButton label="Narx tarixi" onClick={() => setHistoryFor(c)}>
                        <History className="w-4 h-4" />
                      </IconButton>
                    </RowActions>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Xonalar bo'limi */}
        <div className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-5">
          <h2 className="text-lg font-bold text-fg flex items-center gap-2">
            <DoorOpen className="w-5 h-5 text-primary-ink" />
            Xonalar
          </h2>

          <form onSubmit={handleCreateRoom} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input aria-label="Xona (101-xona)"
              type="text"
              required
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="Xona (101-xona)"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <input aria-label="Sig'imi"
              type="number"
              onFocus={(e) => e.currentTarget.select()}
              required
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Sig'imi"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <select aria-label="Filial"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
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
              className="sm:col-span-3 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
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
            <p className="text-sm text-muted">Hozircha xonalar yo&apos;q.</p>
          ) : (
            <div className="divide-y divide-border-subtle">
              {rooms.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-fg text-sm truncate">{r.name}</p>
                    <p className="text-xs text-muted">{r.branch.name}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-primary-soft text-primary-ink whitespace-nowrap">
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
          priceChangeReason: '',
          ...cycleValuesOf(editCourse),
        }}
        fields={[
          { name: 'name', label: 'Kurs nomi', required: true, full: true },
          { name: 'pricingType', label: "To'lov turi", type: 'select', options: PRICING_OPTIONS },
          {
            name: 'monthlyFee',
            label: "Oylik narx (so'm)",
            type: 'money',
            required: true,
            warn: (v) => priceWarnFor('monthlyFee', v, editCourse),
          },
          {
            name: 'lessonPrice',
            label: "Bitta dars narxi (so'm)",
            type: 'money',
            showIf: (v) => v.pricingType === 'PER_LESSON',
            warn: (v) => priceWarnFor('lessonPrice', v, editCourse),
          },
          {
            name: 'packagePrice',
            label: "Paket narxi (so'm)",
            type: 'money',
            showIf: (v) => v.pricingType === 'PACKAGE',
            warn: (v) => priceWarnFor('packagePrice', v, editCourse),
          },
          {
            name: 'packageLessons',
            label: 'Paketdagi darslar soni',
            type: 'number',
            min: 1,
            showIf: (v) => v.pricingType === 'PACKAGE',
          },
          {
            name: 'priceChangeReason',
            label: "Narx o'zgarish sababi",
            full: true,
            placeholder: "Masalan: yangi o'quv yili narxi",
            hint: "Tarixda saqlanadi. Yangi narx faqat keyingi hisoblarga ta'sir qiladi: yozilgan hisoblar o'zgarmaydi.",
            showIf: (v) =>
              !!editCourse && diffPricing(editCourse, coursePricingSnapshot(courseFromValues(v))).length > 0,
          },
          ...cycleFormFields('Kalendar oy (har oy)'),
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
            <b className="text-fg">{removeCourse?.name}</b> kursi o&apos;chiriladi. Kursda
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
            <b className="text-fg">{removeRoom?.name}</b> o&apos;chiriladi. Shu xonadagi
            guruhlar xonasiz qoladi.
          </>
        }
      />
      <PriceConfirmDialog confirm={priceConfirm} onClose={() => setPriceConfirm(null)} />
      <PriceHistoryModal
        entityType="COURSE"
        entityId={historyFor?.id ?? null}
        name={historyFor?.name ?? ''}
        onClose={() => setHistoryFor(null)}
      />
    </div>
  );
}
