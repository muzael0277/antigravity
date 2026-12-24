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
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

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
  /** Uzrli sabab bilan kelmagan (faqat "Kelmadi" holatida; markaz sozlamasiga ko'ra hisob-kitobga ta'sir qiladi) */
  excused?: boolean;
}

const HOMEWORK_LABELS: Record<HomeworkGrade, { label: string; color: string }> = {
  EXCELLENT: {
    label: "A'lo",
    color: 'bg-success text-white border-success',
  },
  GOOD: {
    label: 'Yaxshi',
    color: 'bg-primary text-white border-primary',
  },
  UNSATISFACTORY: {
    label: 'Qoniqarsiz',
    color: 'bg-danger text-white border-danger',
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
        excused: found?.status === 'ABSENT' && found?.excused === true,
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
    let result = await fetchAttendancePayload(
      selectedGroupId ?? groupId,
      selectedDate ?? lessonDate
    );
    // Boshqa sanada tanlangan guruh ko'rinmasligi mumkin (o'rinbosarlik faqat bir kunga)
    if (!result.ok) result = await fetchAttendancePayload('', selectedDate ?? lessonDate);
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
        <PageTitle
          icon={<ClipboardCheck />}
          title="Davomat va Baholash"
          description="Bir tegishda davomat, 1–10 ballik baho va uy vazifasini belgilang."
        />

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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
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
        <div className="p-3.5 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm flex items-center gap-2 animate-fade-in-up">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm animate-fade-in-up">
          {errorMsg}
        </div>
      )}

      {/* Guruh va Sana tanlash */}
      <div className="bg-surface p-5 rounded-2xl border border-border shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-medium text-fg-2 mb-1">
            Guruhni tanlang
          </label>
          <select aria-label="Guruhni tanlang"
            value={groupId}
            onChange={(e) => {
              setGroupId(e.target.value);
              loadAttendance(e.target.value, lessonDate);
            }}
            className="w-full px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.course.name})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-fg-2 mb-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" />
            Dars sanasi
          </label>
          <input aria-label="Dars sanasi"
            type="date"
            value={lessonDate}
            onChange={(e) => {
              setLessonDate(e.target.value);
              loadAttendance(groupId, e.target.value);
            }}
            className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-fg-2 mb-1">
            Bugungi mavzu
          </label>
          <input aria-label="Bugungi mavzu"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Masalan: Present Continuous"
            className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-fg-2 mb-1">
            Keyingi darsga uy vazifasi
          </label>
          <input aria-label="Keyingi darsga uy vazifasi"
            type="text"
            value={homeworkText}
            onChange={(e) => setHomeworkText(e.target.value)}
            placeholder="Unit 4 mashqlar..."
            className="w-full px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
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
        <EmptyState className="bg-surface border border-border rounded-2xl shadow-card" title={<>Hozircha sizga biriktirilgan guruhlar yo&apos;q.</>} />
      ) : students.length === 0 ? (
        <EmptyState className="bg-surface border border-border rounded-2xl shadow-card" title={<>Bu guruhda hali o&apos;quvchilar yo&apos;q. Avval Guruhlar bo&apos;limidan o&apos;quvchi qo&apos;shing.</>} />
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
                className="bg-surface p-4 sm:p-5 rounded-2xl border border-border shadow-sm space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* O'quvchi ismi */}
                  <div>
                    <p className="font-bold text-fg">
                      {idx + 1}. {s.fullName}
                    </p>
                    <p className="text-xs text-muted">{s.phone || 'Telefon yo‘q'}</p>
                  </div>

                  {/* Davomat tugmalari */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'PRESENT', excused: false })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'PRESENT'
                          ? 'bg-success text-white border-success shadow-xs'
                          : 'bg-surface text-fg-2 border-border hover:bg-surface-2'
                      }`}
                    >
                      Keldi
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'LATE', excused: false })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'LATE'
                          ? 'bg-warning text-white border-warning shadow-xs'
                          : 'bg-surface text-fg-2 border-border hover:bg-surface-2'
                      }`}
                    >
                      Kechikdi
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRecord(s.id, { status: 'ABSENT' })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        rec.status === 'ABSENT'
                          ? 'bg-danger text-white border-danger shadow-xs'
                          : 'bg-surface text-fg-2 border-border hover:bg-surface-2'
                      }`}
                    >
                      Kelmadi
                    </button>
                    {rec.status === 'ABSENT' && (
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rec.excused === true}
                          onChange={(e) => updateRecord(s.id, { excused: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                        Uzrli sabab bilan
                      </label>
                    )}
                  </div>
                </div>

                {/* 10 ballik baho va Uy vazifasi alohida tegish */}
                <div className="pt-3 border-t border-border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* 1 dan 10 ballgacha baho */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-muted mr-1.5">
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
                            ? 'bg-primary text-white border-primary shadow-xs'
                            : 'bg-surface-2 text-fg-2 border-border hover:bg-primary-soft'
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
                          : 'bg-surface-3 text-fg-2 border-border hover:bg-surface-4'
                      }`}
                    >
                      <BookOpenCheck className="w-3.5 h-3.5" />
                      {rec.homeworkGrade
                        ? `Uy vazifasi: ${HOMEWORK_LABELS[rec.homeworkGrade].label}`
                        : 'Uy vazifasini tekshirish'}
                    </button>

                    {isPickerOpen && (
                      <div className="flex items-center gap-1.5 bg-surface p-1.5 rounded-xl border border-border shadow-md animate-fade-in-up">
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
                                : 'bg-surface-2 text-fg-2 border-border hover:bg-surface-3'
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
