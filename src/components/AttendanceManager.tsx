'use client';

import { useEffect, useState } from 'react';
import type { AttendanceStatus, HomeworkGrade } from '@prisma/client';
import { fetchJson } from '@/lib/fetch-json';
import { localDateString } from '@/lib/dates';
import ExcelTools from '@/components/ExcelTools';
import {
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Save,
} from 'lucide-react';

interface GroupOption {
  id: string;
  name: string;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  course: { name: string };
}

interface StudentItem {
  id: string;
  fullName: string;
  phone: string | null;
}

interface StudentRecord {
  status: AttendanceStatus;
  score: number | null;
  homeworkGrade: HomeworkGrade | null;
  comment: string;
}

const HOMEWORK_LABELS: Record<HomeworkGrade, { label: string; color: string }> = {
  EXCELLENT: {
    label: "A'lo",
    color: 'bg-emerald-600 text-white border-emerald-600',
  },
  GOOD: {
    label: 'Yaxshi',
    color: 'bg-blue-600 text-white border-blue-600',
  },
  UNSATISFACTORY: {
    label: 'Qoniqarsiz',
    color: 'bg-rose-600 text-white border-rose-600',
  },
};

export default function AttendanceManager() {
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [groupId, setGroupId] = useState('');
  const [lessonDate, setLessonDate] = useState(() => localDateString());
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [topic, setTopic] = useState('');
  const [homeworkText, setHomeworkText] = useState('');
  const [records, setRecords] = useState<Record<string, StudentRecord>>({});
  const [openHomeworkPicker, setOpenHomeworkPicker] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyAttendanceData(data: any) {
    const list: StudentItem[] = data.students || [];
    setStudents(list);
    setTopic(data.lesson?.topic || '');
    setHomeworkText(data.lesson?.homeworkText || '');

    const existingMap: Record<string, StudentRecord> = {};
    for (const s of list) {
      const found = data.lesson?.attendances?.find(
        (a: { studentId: string }) => a.studentId === s.id
      );
      existingMap[s.id] = {
        status: found?.status || 'PRESENT',
        score: found?.score ?? null,
        homeworkGrade: found?.homeworkGrade ?? null,
        comment: found?.comment || '',
      };
    }
    setRecords(existingMap);
  }

  async function fetchAttendancePayload(selectedGroupId: string, selectedDate: string) {
    const query = selectedGroupId
      ? `?groupId=${encodeURIComponent(selectedGroupId)}&date=${encodeURIComponent(selectedDate)}`
      : `?date=${encodeURIComponent(selectedDate)}`;
    const first = await fetchJson<{
      groups?: GroupOption[];
      lesson?: { topic?: string; homeworkText?: string; attendances?: unknown[] };
      students?: StudentItem[];
    }>(`/api/attendance${query}`);

    if (!first.ok) return { ok: false, data: first.data, activeGroupId: selectedGroupId };

    const activeGroupId = selectedGroupId || first.data.groups?.[0]?.id || '';
    if (!selectedGroupId && activeGroupId) {
      const second = await fetchJson<typeof first.data>(
        `/api/attendance?groupId=${encodeURIComponent(activeGroupId)}&date=${encodeURIComponent(selectedDate)}`
      );
      return { ok: second.ok, data: second.data, activeGroupId };
    }

    return { ok: true, data: first.data, activeGroupId };
  }

  async function loadAttendance(selectedGroupId?: string, selectedDate?: string) {
    setLoading(true);
    setSavedMsg('');
    setErrorMsg('');
    const result = await fetchAttendancePayload(
      selectedGroupId ?? groupId,
      selectedDate ?? lessonDate
    );
    if (result.ok) {
      setGroups(result.data.groups || []);
      if (result.activeGroupId && result.activeGroupId !== groupId) {
        setGroupId(result.activeGroupId);
      }
      applyAttendanceData(result.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    fetchAttendancePayload('', localDateString()).then((result) => {
      if (ignore) return;
      if (result.ok) {
        setGroups(result.data.groups || []);
        if (result.activeGroupId) setGroupId(result.activeGroupId);
        applyAttendanceData(result.data);
      }
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, []);

  function updateRecord(studentId: string, patch: Partial<StudentRecord>) {
    setRecords((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {
          status: 'PRESENT',
          score: null,
          homeworkGrade: null,
          comment: '',
        }),
        ...patch,
      },
    }));
  }

  async function handleSave() {
    if (!groupId) return;
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      const payload = {
        groupId,
        lessonDate,
        topic,
        homeworkText,
        records: students.map((s) => ({
          studentId: s.id,
          ...(records[s.id] || {
            status: 'PRESENT',
            score: null,
            homeworkGrade: null,
            comment: '',
          }),
        })),
      };

      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setSavedMsg("Davomat, baholar (1–10) va uy vazifasi saqlandi!");
      } else {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.error || "Saqlashda xatolik yuz berdi");
      }
    } catch {
      setErrorMsg('Server bilan aloqa uzildi');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <ClipboardCheck className="w-6 h-6 text-blue-600" />
            Davomat va Baholash
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Bir tegishda davomat, 1–10 ballik baho va uy vazifasini belgilang.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {groupId && (
            <ExcelTools
              exports={[
                {
                  label: 'Davomat (.xlsx)',
                  href: `/api/excel/export?type=attendance&groupId=${encodeURIComponent(groupId)}`,
                },
              ]}
            />
          )}
          <button
            onClick={handleSave}
            disabled={saving || students.length === 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Darsni saqlash
          </button>
        </div>
      </div>

      {savedMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2 animate-fade-in-up">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm animate-fade-in-up">
          {errorMsg}
        </div>
      )}

      {/* Guruh va Sana tanlash */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Guruhni tanlang
          </label>
          <select
            value={groupId}
            onChange={(e) => {
              setGroupId(e.target.value);
              loadAttendance(e.target.value, lessonDate);
            }}
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none focus:border-blue-500"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.course.name})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" />
            Dars sanasi
          </label>
          <input
            type="date"
            value={lessonDate}
            onChange={(e) => {
              setLessonDate(e.target.value);
              loadAttendance(groupId, e.target.value);
            }}
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Bugungi mavzu
          </label>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Masalan: Present Continuous"
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Keyingi darsga uy vazifasi
          </label>
          <input
            type="text"
            value={homeworkText}
            onChange={(e) => setHomeworkText(e.target.value)}
            placeholder="Unit 4 mashqlar..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* O'quvchilar ro'yxati */}
      {loading ? (
        <div className="space-y-3">
          <div className="h-24 rounded-2xl skeleton-shimmer" />
          <div className="h-24 rounded-2xl skeleton-shimmer" />
          <div className="h-24 rounded-2xl skeleton-shimmer" />
        </div>
      ) : groups.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
          Hozircha sizga biriktirilgan guruhlar yo&apos;q.
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
          Bu guruhda hali o&apos;quvchilar yo&apos;q. Avval Guruhlar bo&apos;limidan o&apos;quvchi qo&apos;shing.
        </div>
      ) : (
        <div className="space-y-3">
          {students.map((s, idx) => {
            const rec = records[s.id] || {
              status: 'PRESENT' as AttendanceStatus,
              score: null,
              homeworkGrade: null,
              comment: '',
            };
            const isPickerOpen = openHomeworkPicker === s.id;

            return (
              <div
                key={s.id}
                className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* O'quvchi ismi */}
                  <div>
                    <p className="font-bold text-slate-900">
                      {idx + 1}. {s.fullName}
                    </p>
                    <p className="text-xs text-slate-400">{s.phone || 'Telefon yo‘q'}</p>
                  </div>

                  {/* Davomat tugmalari */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'PRESENT' })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'PRESENT'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Keldi
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'LATE' })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'LATE'
                          ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Kechikdi
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'ABSENT' })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'ABSENT'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Kelmadi
                    </button>
                  </div>
                </div>

                {/* 10 ballik baho va Uy vazifasi alohida tegish */}
                <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* 1 dan 10 ballgacha baho */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-slate-500 mr-1.5">
                      Baho (1–10):
                    </span>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() =>
                          updateRecord(s.id, {
                            score: rec.score === num ? null : num,
                          })
                        }
                        className={`w-7 h-7 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          rec.score === num
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-blue-50'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>

                  {/* Uy vazifasi alohida tegish: bosganda A'lo, Yaxshi, Qoniqarsiz chiqadi */}
                  <div className="relative flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenHomeworkPicker(isPickerOpen ? null : s.id)
                      }
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.homeworkGrade
                          ? HOMEWORK_LABELS[rec.homeworkGrade].color
                          : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      <BookOpenCheck className="w-3.5 h-3.5" />
                      {rec.homeworkGrade
                        ? `Uy vazifasi: ${HOMEWORK_LABELS[rec.homeworkGrade].label}`
                        : 'Uy vazifasini tekshirish'}
                    </button>

                    {isPickerOpen && (
                      <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200 shadow-md animate-fade-in-up">
                        {(
                          ['EXCELLENT', 'GOOD', 'UNSATISFACTORY'] as HomeworkGrade[]
                        ).map((grade) => (
                          <button
                            key={grade}
                            type="button"
                            onClick={() => {
                              updateRecord(s.id, { homeworkGrade: grade });
                              setOpenHomeworkPicker(null);
                            }}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                              rec.homeworkGrade === grade
                                ? HOMEWORK_LABELS[grade].color
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {HOMEWORK_LABELS[grade].label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
