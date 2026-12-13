'use client';

import { useEffect, useRef, useState } from 'react';
import type { AssignmentType, HomeworkGrade } from '@prisma/client';
import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface GroupOption {
  id: string;
  name: string;
  course: { name: string };
  _count: { students: number };
}

interface QuizQuestion {
  id?: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption?: string;
}

interface SubmissionRow {
  id: string;
  studentId: string;
  student?: { id: string; fullName: string; phone: string | null };
  answerText: string | null;
  externalUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  quizCorrectCount: number | null;
  quizTotalCount: number | null;
  score: number | null;
  homeworkGrade: HomeworkGrade | null;
  teacherComment: string | null;
  submittedAt: string;
}

interface AssignmentRow {
  id: string;
  type: AssignmentType;
  title: string;
  description: string | null;
  dueDate: string | null;
  timeLimitMin: number | null;
  externalUrl: string | null;
  attachmentName: string | null;
  attachmentSize: number | null;
  createdAt: string;
  group: { id: string; name: string; course: { name: string }; teacher?: { id: string; fullName: string } | null };
  teacher: { id: string; fullName: string };
  questions: QuizQuestion[];
  submissions?: SubmissionRow[];
  mySubmission?: SubmissionRow | null;
}

const HW_OPTIONS: { value: HomeworkGrade; label: string; cls: string }[] = [
  { value: 'EXCELLENT', label: "A'lo", cls: 'bg-emerald-600 text-white border-emerald-600' },
  { value: 'GOOD', label: 'Yaxshi', cls: 'bg-blue-600 text-white border-blue-600' },
  {
    value: 'UNSATISFACTORY',
    label: 'Qoniqarsiz',
    cls: 'bg-rose-600 text-white border-rose-600',
  },
];

const HW_MAP: Record<HomeworkGrade, string> = {
  EXCELLENT: "A'lo",
  GOOD: 'Yaxshi',
  UNSATISFACTORY: 'Qoniqarsiz',
};

/** Faqat http(s) havolalarni ko'rsatish (eski xavfli havolalardan himoya) */
function isHttpUrl(url: string | null | undefined): boolean {
  return !!url && /^https?:\/\//i.test(url);
}

export default function AssignmentsManager({
  canManage,
  isParent,
}: {
  canManage: boolean;
  isParent: boolean;
}) {
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Ustoz formasi
  const [type, setType] = useState<AssignmentType>('HOMEWORK');
  const [groupId, setGroupId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [timeLimitMin, setTimeLimitMin] = useState('15');
  const [externalUrl, setExternalUrl] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([
    {
      questionText: '',
      optionA: '',
      optionB: '',
      optionC: '',
      optionD: '',
      correctOption: '',
    },
  ]);
  const fileRef = useRef<HTMLInputElement>(null);
  const quizExcelRef = useRef<HTMLInputElement>(null);

  // Tahrirlash rejimi
  const [editing, setEditing] = useState<AssignmentRow | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [removing, setRemoving] = useState<AssignmentRow | null>(null);
  const questionsLocked = !!editing && (editing.submissions?.length || 0) > 0;

  function resetForm() {
    setEditing(null);
    setRemoveAttachment(false);
    setTitle('');
    setDescription('');
    setDueDate('');
    setExternalUrl('');
    setTimeLimitMin('15');
    setQuestions([{
      questionText: '',
      optionA: '',
      optionB: '',
      optionC: '',
      optionD: '',
      correctOption: '',
    }]);
    if (fileRef.current) fileRef.current.value = '';
  }

  function startEdit(a: AssignmentRow) {
    setError('');
    setEditing(a);
    setRemoveAttachment(false);
    setType(a.type);
    setGroupId(a.group.id);
    setTitle(a.title);
    setDescription(a.description || '');
    setDueDate(a.dueDate || '');
    setExternalUrl(a.externalUrl || '');
    setTimeLimitMin(String(a.timeLimitMin || 15));
    setQuestions(
      a.questions.length
        ? a.questions.map((q) => ({
            questionText: q.questionText,
            optionA: q.optionA,
            optionB: q.optionB,
            optionC: q.optionC === '-' ? '' : q.optionC,
            optionD: q.optionD === '-' ? '' : q.optionD,
            correctOption: q.correctOption || '',
          }))
        : [{
      questionText: '',
      optionA: '',
      optionB: '',
      optionC: '',
      optionD: '',
      correctOption: '',
    }]
    );
    if (fileRef.current) fileRef.current.value = '';
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Baholash (ustoz)
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<
      string,
      { score: string; homeworkGrade: HomeworkGrade | null; teacherComment: string }
    >
  >({});
  const [gradingId, setGradingId] = useState<string | null>(null);

  // O'quvchi topshirish formasi
  const [activeSubmitId, setActiveSubmitId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [studentUrl, setStudentUrl] = useState('');
  const studentFileRef = useRef<HTMLInputElement>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});

  async function reload() {
    const { ok, data } = await fetchJson<{
      groups?: GroupOption[];
      assignments?: AssignmentRow[];
    }>('/api/assignments');
    if (ok) {
      if (data.groups) {
        setGroups(data.groups);
        if (data.groups[0]?.id) setGroupId((prev) => prev || data.groups![0].id);
      }
      setAssignments(data.assignments || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ groups?: GroupOption[]; assignments?: AssignmentRow[] }>(
      '/api/assignments'
    ).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) {
        if (data.groups) {
          setGroups(data.groups);
          const first = data.groups[0]?.id;
          if (first) setGroupId((prev) => prev || first);
        }
        setAssignments(data.assignments || []);
      }
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function handleQuizExcelImport(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError('');
    const fd = new FormData();
    fd.append('file', f);
    const res = await fetch('/api/assignments/import-quiz', {
      method: 'POST',
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Excel'dan o'qishda xatolik");
    } else if (Array.isArray(data.questions)) {
      setQuestions(data.questions);
    }
    if (quizExcelRef.current) quizExcelRef.current.value = '';
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const file = fileRef.current?.files?.[0];
    if (file && file.size > 5 * 1024 * 1024) {
      setError('Fayl hajmi 5 MB dan oshmasligi kerak');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      if (editing) fd.append('id', editing.id);
      fd.append('groupId', groupId);
      fd.append('type', type);
      fd.append('title', title);
      if (description) fd.append('description', description);
      if (dueDate) fd.append('dueDate', dueDate);
      if (type === 'QUIZ') {
        fd.append('timeLimitMin', timeLimitMin);
        if (!questionsLocked) fd.append('questionsJson', JSON.stringify(questions));
      }
      if (externalUrl) fd.append('externalUrl', externalUrl);
      if (file) fd.append('file', file);
      if (editing && removeAttachment) fd.append('removeAttachment', '1');

      const res = await fetch('/api/assignments', {
        method: editing ? 'PATCH' : 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || (editing ? 'Saqlashda xatolik' : 'Yaratishda xatolik'));
        return;
      }

      resetForm();
      setShowForm(false);
      await reload();
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    const res = await fetch(`/api/assignments?id=${encodeURIComponent(removing.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error || "O'chirishda xatolik";
    }
    if (editing?.id === removing.id) {
      resetForm();
      setShowForm(false);
    }
    await reload();
  }

  async function handleGrade(assignmentId: string, sub: SubmissionRow) {
    const draft = gradeDrafts[sub.id] || {
      score: sub.score ? String(sub.score) : '9',
      homeworkGrade: sub.homeworkGrade || 'EXCELLENT',
      teacherComment: sub.teacherComment || '',
    };
    setGradingId(sub.id);
    try {
      const res = await fetch(`/api/assignments/${assignmentId}/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId: sub.id,
          score: draft.score ? Number(draft.score) : null,
          homeworkGrade: draft.homeworkGrade,
          teacherComment: draft.teacherComment,
        }),
      });
      if (res.ok) await reload();
    } finally {
      setGradingId(null);
    }
  }

  async function handleStudentSubmit(a: AssignmentRow) {
    setError('');
    setSubmitting(true);
    try {
      if (a.type === 'QUIZ') {
        const res = await fetch(`/api/assignments/${a.id}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: quizAnswers }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Xatolik');
          return;
        }
      } else {
        const file = studentFileRef.current?.files?.[0];
        if (file && file.size > 5 * 1024 * 1024) {
          setError('Fayl hajmi 5 MB dan oshmasligi kerak');
          return;
        }
        const fd = new FormData();
        if (answerText.trim()) fd.append('answerText', answerText.trim());
        if (studentUrl.trim()) fd.append('externalUrl', studentUrl.trim());
        if (file) fd.append('file', file);

        const res = await fetch(`/api/assignments/${a.id}/submit`, {
          method: 'POST',
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Xatolik');
          return;
        }
      }
      setActiveSubmitId(null);
      setAnswerText('');
      setStudentUrl('');
      setQuizAnswers({});
      if (studentFileRef.current) studentFileRef.current.value = '';
      await reload();
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <BookOpenCheck className="w-6 h-6 text-blue-600" />
            Vazifalar va Onlayn Testlar
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {canManage
              ? "Barcha fanlar uchun uy vazifasi (rasm, PDF, audio, havola) va avto-tekshiriladigan testlar joylang."
              : "Guruhlaringiz bo'yicha uy vazifalari, onlayn testlar va baholar."}
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              if (editing) resetForm();
              setShowForm((v) => (editing ? true : !v));
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi vazifa / test
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {/* Ustoz uchun yaratish formasi */}
      {showForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 animate-fade-in-up"
        >
          {editing && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
              <span>
                <b>&quot;{editing.title}&quot;</b> tahrirlanmoqda
              </span>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold hover:underline cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Bekor qilish
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!editing}
              onClick={() => setType('HOMEWORK')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                type === 'HOMEWORK'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              Uy vazifasi (Fayl / Matn / Audio)
            </button>
            <button
              type="button"
              disabled={!!editing}
              onClick={() => setType('QUIZ')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                type === 'QUIZ'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              Onlayn Test (Avto-baholash)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Guruh *
              </label>
              <select
                required
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.course.name})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Sarlavha *
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Masalan: Unit 4 — Listening & Essay"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Muddat (deadline)
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
                />
              </div>
              {type === 'QUIZ' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Vaqt (daqiqa)
                  </label>
                  <input
                    type="number"
                    onFocus={(e) => e.currentTarget.select()}
                    min={1}
                    value={timeLimitMin}
                    onChange={(e) => setTimeLimitMin(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Vazifa sharti / ko&apos;rsatma
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="O'quvchilar nima qilishi kerakligini yozing..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Havola (YouTube, Drive, GitHub — ixtiyoriy)
              </label>
              <input
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Fayl biriktirish (rasm, PDF, MP3 audio, Word — max 5 MB)
              </label>
              <input ref={fileRef} type="file" className="text-xs text-slate-600 mt-1" />
              {editing?.attachmentName && (
                <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={removeAttachment}
                    onChange={(e) => setRemoveAttachment(e.target.checked)}
                  />
                  Joriy faylni o&apos;chirish ({editing.attachmentName}). Yangi fayl tanlansa, u almashtiriladi.
                </label>
              )}
            </div>
          </div>

          {/* Test savollari */}
          {type === 'QUIZ' && questionsLocked && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Bu testni o&apos;quvchilar allaqachon yechgan, shuning uchun savollarni o&apos;zgartirib
              bo&apos;lmaydi (natijalar buzilmasligi uchun). Sarlavha, muddat va boshqa
              ma&apos;lumotlarni tahrirlash mumkin.
            </div>
          )}
          {type === 'QUIZ' && !questionsLocked && (
            <div className="space-y-4 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-indigo-600" />
                  Test savollari ({questions.length} ta)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/excel/export?type=template&target=quiz"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Test shabloni (.xlsx)
                  </a>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 cursor-pointer hover:bg-emerald-100">
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel&apos;dan yuklash
                    <input
                      ref={quizExcelRef}
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={handleQuizExcelImport}
                    />
                  </label>
                </div>
              </div>

              {questions.map((q, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600">
                      {idx + 1}-savol
                    </span>
                    {questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuestions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-500 hover:text-rose-700 text-xs"
                      >
                        O&apos;chirish
                      </button>
                    )}
                  </div>
                  <input
                    required
                    value={q.questionText}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, questionText: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Savol matni..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                      const key = `option${opt}` as keyof QuizQuestion;
                      return (
                        <input
                          key={opt}
                          required={opt === 'A' || opt === 'B'}
                          value={String(q[key] || '')}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, [key]: e.target.value } : item
                              )
                            )
                          }
                          placeholder={`${opt} varianti`}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                      );
                    })}
                    <select
                      value={q.correctOption || ''}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, correctOption: e.target.value } : item
                          )
                        )
                      }
                      className="px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800"
                    >
                      <option value="" disabled>To&apos;g&apos;ri javobni tanlang</option>
                      <option value="A">To&apos;g&apos;ri: A</option>
                      <option value="B">To&apos;g&apos;ri: B</option>
                      <option value="C">To&apos;g&apos;ri: C</option>
                      <option value="D">To&apos;g&apos;ri: D</option>
                    </select>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    {
                      questionText: '',
                      optionA: '',
                      optionB: '',
                      optionC: '',
                      optionD: '',
                      correctOption: '',
                    },
                  ])
                }
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                + Yana savol qo&apos;shish
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {editing ? "O'zgarishlarni saqlash" : 'Vazifani joylash'}
            </button>
          </div>
        </form>
      )}

      {/* Vazifalar ro'yxati */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : assignments.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
          Hali vazifalar yoki testlar joylanmagan.
        </div>
      ) : (
        <div className="space-y-4">
          {assignments.map((a) => {
            const sub = a.mySubmission;
            return (
              <div
                key={a.id}
                className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          a.type === 'QUIZ'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {a.type === 'QUIZ'
                          ? `Onlayn test (${a.questions.length} savol)`
                          : 'Uy vazifasi'}
                      </span>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {a.group.name} &bull; {a.group.course.name}
                      </span>
                      {a.dueDate && (
                        <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full">
                          Muddat: {a.dueDate}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-900 text-base mt-2">
                      {a.title}
                    </h3>
                    <p className="text-xs text-slate-400">Ustoz: {a.group.teacher?.fullName ?? a.teacher.fullName}</p>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === a.id ? null : a.id))
                        }
                        className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Javoblar ({a.submissions?.length || 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(a)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                        title="Tahrirlash"
                        aria-label="Tahrirlash"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving(a)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="O'chirish"
                        aria-label="O'chirish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {a.description && (
                  <p className="text-sm text-slate-700 whitespace-pre-line">
                    {a.description}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {a.attachmentName && (
                    <a
                      href={`/api/files/assignment/${a.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg hover:bg-blue-100"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {a.attachmentName}
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {isHttpUrl(a.externalUrl) && (
                    <a
                      href={a.externalUrl!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg hover:bg-indigo-100"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Havolani ochish
                    </a>
                  )}
                </div>

                {/* O'quvchi / Ota-ona natijasi va topshirish */}
                {!canManage && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {sub && (
                      <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            Topshirilgan
                          </span>
                          <div className="flex items-center gap-2">
                            {sub.quizTotalCount !== null && (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                                Test: {sub.quizCorrectCount}/{sub.quizTotalCount}
                              </span>
                            )}
                            {sub.score !== null && (
                              <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white font-bold">
                                {sub.score}/10 ball
                              </span>
                            )}
                            {sub.homeworkGrade && (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white font-semibold">
                                {HW_MAP[sub.homeworkGrade]}
                              </span>
                            )}
                          </div>
                        </div>
                        {sub.teacherComment && (
                          <p className="text-slate-700">
                            <strong>Ustoz izohi:</strong> {sub.teacherComment}
                          </p>
                        )}
                      </div>
                    )}

                    {!isParent && !(a.type === 'QUIZ' && sub) && (
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubmitId((prev) => (prev === a.id ? null : a.id));
                            setQuizAnswers({});
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {a.type === 'QUIZ'
                            ? 'Testni boshlash'
                            : sub
                            ? 'Javobni yangilash'
                            : 'Javob topshirish'}
                        </button>

                        {activeSubmitId === a.id && (
                          <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            {a.type === 'QUIZ' ? (
                              <div className="space-y-4">
                                {a.questions.map((q, idx) => (
                                  <div key={q.id || idx} className="space-y-2">
                                    <p className="text-sm font-semibold text-slate-800">
                                      {idx + 1}. {q.questionText}
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                                        const text = String(
                                          q[`option${opt}` as keyof QuizQuestion] || ''
                                        );
                                        if (text === '-') return null;
                                        const chosen = quizAnswers[q.id!] === opt;
                                        return (
                                          <button
                                            key={opt}
                                            type="button"
                                            onClick={() =>
                                              setQuizAnswers((prev) => ({
                                                ...prev,
                                                [q.id!]: opt,
                                              }))
                                            }
                                            className={`text-left px-3 py-2 rounded-lg border text-xs font-medium transition cursor-pointer ${
                                              chosen
                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                            }`}
                                          >
                                            <strong>{opt})</strong> {text}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleStudentSubmit(a)}
                                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Testni yakunlash va tekshirish
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-3">
                                <textarea
                                  rows={3}
                                  value={answerText}
                                  onChange={(e) => setAnswerText(e.target.value)}
                                  placeholder="Javobingizni yozing..."
                                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                                />
                                <input
                                  value={studentUrl}
                                  onChange={(e) => setStudentUrl(e.target.value)}
                                  placeholder="Havola (GitHub, Google Docs — ixtiyoriy)"
                                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                                    <Paperclip className="w-4 h-4" />
                                    <span>Fayl (daftar rasmi, PDF, audio — max 5 MB):</span>
                                    <input ref={studentFileRef} type="file" />
                                  </label>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleStudentSubmit(a)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    <Upload className="w-3.5 h-3.5" />
                                    Yuborish
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Ustoz uchun topshirilgan javoblar va baholash */}
                {canManage && expandedId === a.id && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {(!a.submissions || a.submissions.length === 0) ? (
                      <p className="text-xs text-slate-400">Hali javob topshirilmagan.</p>
                    ) : (
                      a.submissions.map((s) => {
                        const d = gradeDrafts[s.id] || {
                          score: s.score ? String(s.score) : '9',
                          homeworkGrade: s.homeworkGrade || 'EXCELLENT',
                          teacherComment: s.teacherComment || '',
                        };
                        return (
                          <div
                            key={s.id}
                            className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-sm text-slate-800">
                                {s.student?.fullName}
                              </span>
                              <div className="flex items-center gap-2 text-xs">
                                {s.quizTotalCount !== null && (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                                    Test: {s.quizCorrectCount}/{s.quizTotalCount}
                                  </span>
                                )}
                                <span className="text-slate-400">
                                  {new Date(s.submittedAt).toLocaleString('uz-UZ')}
                                </span>
                              </div>
                            </div>

                            {s.answerText && (
                              <p className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                                {s.answerText}
                              </p>
                            )}

                            <div className="flex flex-wrap gap-2">
                              {s.fileName && (
                                <a
                                  href={`/api/files/submission/${s.id}`}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  {s.fileName}
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                              )}
                              {isHttpUrl(s.externalUrl) && (
                                <a
                                  href={s.externalUrl!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Havola
                                </a>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <select
                                value={d.score}
                                onChange={(e) =>
                                  setGradeDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, score: e.target.value },
                                  }))
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                              >
                                {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                                  <option key={n} value={n}>
                                    {n} ball
                                  </option>
                                ))}
                              </select>

                              {HW_OPTIONS.map((opt) => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [s.id]: { ...d, homeworkGrade: opt.value },
                                    }))
                                  }
                                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                    d.homeworkGrade === opt.value
                                      ? opt.cls
                                      : 'bg-white border-slate-200 text-slate-600'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}

                              <input
                                value={d.teacherComment}
                                onChange={(e) =>
                                  setGradeDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, teacherComment: e.target.value },
                                  }))
                                }
                                placeholder="Izoh..."
                                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                              />

                              <button
                                type="button"
                                disabled={gradingId === s.id}
                                onClick={() => handleGrade(a.id, s)}
                                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                {gradingId === s.id ? '...' : 'Baholash'}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={!!removing}
        title="Vazifani o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          <>
            <b className="text-slate-900">{removing?.title}</b> va unga topshirilgan barcha javoblar
            ({removing?.submissions?.length || 0} ta) butunlay o&apos;chiriladi.
          </>
        }
      />
    </div>
  );
}
