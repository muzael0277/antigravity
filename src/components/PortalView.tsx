'use client';

import { useEffect, useState } from 'react';
import type { AttendanceStatus, HomeworkGrade } from '@prisma/client';
import { fetchJson } from '@/lib/fetch-json';
import {
  BookOpen,
  CalendarCheck,
  Clock,
  GraduationCap,
  HeartHandshake,
  Star,
} from 'lucide-react';

interface GroupInfo {
  id: string;
  name: string;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  course: { name: string; monthlyFee: number };
  teacher: { fullName: string };
  room: { name: string } | null;
}

interface AttendanceRecord {
  id: string;
  status: AttendanceStatus;
  score: number | null;
  homeworkGrade: HomeworkGrade | null;
  lesson: {
    lessonDate: string;
    topic: string | null;
    homeworkText: string | null;
    group: { name: string; course: { name: string } };
  };
}

interface ChildItem {
  id: string;
  fullName: string;
  phone: string | null;
}

const STATUS_BADGE: Record<AttendanceStatus, { label: string; cls: string }> = {
  PRESENT: { label: 'Keldi', cls: 'bg-emerald-50 text-emerald-700' },
  LATE: { label: 'Kechikdi', cls: 'bg-amber-50 text-amber-700' },
  ABSENT: { label: 'Kelmadi', cls: 'bg-rose-50 text-rose-700' },
};

const HW_BADGE: Record<HomeworkGrade, { label: string; cls: string }> = {
  EXCELLENT: { label: "A'lo", cls: 'bg-emerald-600 text-white' },
  GOOD: { label: 'Yaxshi', cls: 'bg-blue-600 text-white' },
  UNSATISFACTORY: { label: 'Qoniqarsiz', cls: 'bg-rose-600 text-white' },
};

export default function PortalView({ mode }: { mode: 'student' | 'parent' }) {
  const [children, setChildren] = useState<ChildItem[]>([]);
  const [activeStudentId, setActiveStudentId] = useState('');
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [attendances, setAttendances] = useState<AttendanceRecord[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const portalUrl = (studentId?: string) =>
    `/api/student/portal${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyPortal({ ok, data }: { ok: boolean; data: any }) {
    if (ok) {
      if (data.children) setChildren(data.children);
      if (data.activeStudentId) setActiveStudentId(data.activeStudentId);
      setGroups(data.groups || []);
      setAttendances(data.attendances || []);
      setBalance(typeof data.balance === 'number' ? data.balance : null);
    }
    setLoading(false);
  }

  async function loadPortal(studentId?: string) {
    setLoading(true);
    applyPortal(await fetchJson(portalUrl(studentId)));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson(portalUrl()).then((r) => {
      if (!ignore) applyPortal(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  const presentCount = attendances.filter((a) => a.status === 'PRESENT').length;
  const scored = attendances.filter((a) => a.score !== null);
  const avgScore =
    scored.length > 0
      ? (scored.reduce((acc, a) => acc + (a.score || 0), 0) / scored.length).toFixed(1)
      : '—';

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            {mode === 'parent' ? (
              <HeartHandshake className="w-6 h-6 text-indigo-600" />
            ) : (
              <GraduationCap className="w-6 h-6 text-blue-600" />
            )}
            {mode === 'parent' ? 'Farzandim nazorati' : 'Mening darslarim'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {mode === 'parent'
              ? "Farzandingizning dars jadvali, davomati, baholari (1–10) va uy vazifasi natijalari."
              : "Dars jadvalingiz, davomatingiz, baholaringiz (1–10) va uy vazifalaringiz."}
          </p>
        </div>

        {mode === 'parent' && children.length > 0 && (
          <select
            value={activeStudentId}
            onChange={(e) => {
              setActiveStudentId(e.target.value);
              loadPortal(e.target.value);
            }}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 outline-none focus:border-blue-500"
          >
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                Farzand: {c.fullName}
              </option>
            ))}
          </select>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-2xl skeleton-shimmer" />
            <div className="h-24 rounded-2xl skeleton-shimmer" />
            <div className="h-24 rounded-2xl skeleton-shimmer" />
          </div>
          <div className="h-48 rounded-2xl skeleton-shimmer" />
        </div>
      ) : mode === 'parent' && children.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
          Sizga hali farzandingiz profili bog&apos;lanmagan. Markaz adminiga murojaat qiling.
        </div>
      ) : (
        <>
          {/* Qisqa statistika */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Balans</p>
              <p
                className={`text-2xl font-bold mt-1 ${
                  balance !== null && balance < 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {balance === null ? '—' : `${balance.toLocaleString('ru-RU')} so'm`}
              </p>
              {balance !== null && balance < 0 && (
                <p className="text-xs font-semibold text-rose-500 mt-0.5">Qarzi bor</p>
              )}
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Faol guruhlar</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-600" />
                {groups.length}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Qatnashgan darslar</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1 flex items-center gap-2">
                <CalendarCheck className="w-5 h-5" />
                {presentCount} / {attendances.length}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
              <p className="text-xs font-medium text-slate-500">O&apos;rtacha baho (1–10)</p>
              <p className="text-2xl font-bold text-indigo-600 mt-1 flex items-center gap-2">
                <Star className="w-5 h-5" />
                {avgScore}
              </p>
            </div>
          </div>

          {/* Guruhlar va Dars jadvali */}
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">Dars jadvali</h2>
            {groups.length === 0 ? (
              <p className="text-sm text-slate-500 bg-white p-5 rounded-2xl border border-slate-200">
                Hozircha guruhlarga biriktirilmagan.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-start justify-between"
                  >
                    <div>
                      <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
                        {g.course.name}
                      </span>
                      <h3 className="font-bold text-slate-900 mt-1.5">{g.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        O&apos;qituvchi: {g.teacher.fullName}
                        {g.room ? ` • ${g.room.name}` : ''}
                      </p>
                    </div>
                    <div className="text-right text-xs text-slate-600">
                      <p className="font-semibold flex items-center justify-end gap-1">
                        <Clock className="w-3.5 h-3.5 text-indigo-600" />
                        {g.startTime} - {g.endTime}
                      </p>
                      <p className="text-slate-400 mt-0.5">{g.daysOfWeek}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Oxirgi darslar, baholar va uy vazifasi */}
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Davomat, Baholar va Uy vazifasi
            </h2>
            {attendances.length === 0 ? (
              <p className="text-sm text-slate-500 bg-white p-5 rounded-2xl border border-slate-200">
                Hali dars natijalari kiritilmagan.
              </p>
            ) : (
              <div className="space-y-3">
                {attendances.map((a) => (
                  <div
                    key={a.id}
                    className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-semibold text-slate-700">
                          {a.lesson.lessonDate}
                        </span>
                        <span>&bull;</span>
                        <span>
                          {a.lesson.group.name} ({a.lesson.group.course.name})
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-1">
                        {a.lesson.topic || 'Mavzu kiritilmagan'}
                      </p>
                      {a.lesson.homeworkText && (
                        <p className="text-xs text-slate-500 mt-1">
                          Uy vazifasi: {a.lesson.homeworkText}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-semibold ${
                          STATUS_BADGE[a.status].cls
                        }`}
                      >
                        {STATUS_BADGE[a.status].label}
                      </span>

                      {a.score !== null && (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700">
                          Baho: {a.score}/10
                        </span>
                      )}

                      {a.homeworkGrade && (
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold ${
                            HW_BADGE[a.homeworkGrade].cls
                          }`}
                        >
                          Vazifa: {HW_BADGE[a.homeworkGrade].label}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
