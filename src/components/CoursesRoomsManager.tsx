'use client';

import { useEffect, useState } from 'react';
import { BookOpen, DoorOpen, Loader2, Plus } from 'lucide-react';

interface CourseRow {
  id: string;
  name: string;
  description: string | null;
  monthlyFee: number;
  durationMonths: number;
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

  const [courseName, setCourseName] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('500000');
  const [durationMonths, setDurationMonths] = useState('6');
  const [savingCourse, setSavingCourse] = useState(false);

  const [roomName, setRoomName] = useState('');
  const [capacity, setCapacity] = useState('16');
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
    try {
      const res = await fetch('/api/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: courseName,
          monthlyFee: Number(monthlyFee),
          durationMonths: Number(durationMonths),
          branchId: branchId || null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCourses((prev) => [data.course, ...prev]);
        setCourseName('');
      }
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
            <input
              type="number"
              required
              min={0}
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(e.target.value)}
              placeholder="Oylik narx (so'm)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
            />
            <input
              type="number"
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
                <div key={c.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{c.name}</p>
                    <p className="text-xs text-slate-500">
                      {c.durationMonths} oy &bull; {c._count.groups} ta guruh
                    </p>
                  </div>
                  <span className="text-sm font-bold text-blue-600">
                    {c.monthlyFee.toLocaleString('uz-UZ')} so&apos;m
                  </span>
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
                <div key={r.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{r.name}</p>
                    <p className="text-xs text-slate-500">{r.branch.name}</p>
                  </div>
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                    {r.capacity} o&apos;rin
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
