'use client';

import { useEffect, useRef, useState } from 'react';
import type { AssignmentType, HomeworkGrade } from '@prisma/client';
import {
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  PlayCircle,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ExamBuilder from '@/components/exam/ExamBuilder';
import ExamTaker from '@/components/exam/ExamTaker';
import ExamResults from '@/components/exam/ExamResults';
import { PageTitle } from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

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
  questionCount?: number;
  showScore?: boolean;
  _count?: { attempts: number; sections: number };
  submissions?: SubmissionRow[];
  mySubmission?: SubmissionRow | null;
}

const HW_OPTIONS: { value: HomeworkGrade; label: string; cls: string }[] = [
  { value: 'EXCELLENT', label: "A'lo", cls: 'bg-success text-white border-success' },
  { value: 'GOOD', label: 'Yaxshi', cls: 'bg-primary text-white border-primary' },
  {
    value: 'UNSATISFACTORY',
    label: 'Qoniqarsiz',
    cls: 'bg-danger text-white border-danger',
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
  const [externalUrl, setExternalUrl] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Tahrirlash rejimi
  const [editing, setEditing] = useState<AssignmentRow | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [removing, setRemoving] = useState<AssignmentRow | null>(null);
  // Onlayn test (konstruktor, yechish, natijalar)
  const [builder, setBuilder] = useState<{ id: string | null } | null>(null);
  const [taking, setTaking] = useState<AssignmentRow | null>(null);
  const [resultsFor, setResultsFor] = useState<AssignmentRow | null>(null);
  const [targetStudentId, setTargetStudentId] = useState<string | null>(null);

  function resetForm() {
    setEditing(null);
    setRemoveAttachment(false);
    setTitle('');
    setDescription('');
    setDueDate('');
    setExternalUrl('');
    if (fileRef.current) fileRef.current.value = '';
  }

  function openBuilder(id: string | null) {
    setError('');
    resetForm();
    setShowForm(false);
    setBuilder({ id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function startEdit(a: AssignmentRow) {
    if (a.type === 'QUIZ') {
      openBuilder(a.id);
      return;
    }
    setError('');
    setEditing(a);
    setRemoveAttachment(false);
    setType(a.type);
    setGroupId(a.group.id);
    setTitle(a.title);
    setDescription(a.description || '');
    setDueDate(a.dueDate || '');
    setExternalUrl(a.externalUrl || '');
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

  async function reload() {
    const { ok, data } = await fetchJson<{
      groups?: GroupOption[];
      assignments?: AssignmentRow[];
      studentId?: string;
    }>('/api/assignments');
    if (ok) {
      setTargetStudentId(data.studentId ?? null);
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
    fetchJson<{ groups?: GroupOption[]; assignments?: AssignmentRow[]; studentId?: string }>(
      '/api/assignments'
    ).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) {
        setTargetStudentId(data.studentId ?? null);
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
      {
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
        <PageTitle
          icon={<BookOpenCheck />}
          title="Vazifalar va Onlayn Testlar"
          description={canManage
              ? "Barcha fanlar uchun uy vazifasi (rasm, PDF, audio, havola) va avto-tekshiriladigan testlar joylang."
              : "Guruhlaringiz bo'yicha uy vazifalari, onlayn testlar va baholar."}
        />

        {canManage && (
          <button
            type="button"
            onClick={() => {
              if (editing) resetForm();
              setBuilder(null);
              setType('HOMEWORK');
              setShowForm((v) => (editing ? true : !v));
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi vazifa
          </button>
        )}
        {canManage && (
          <button
            type="button"
            onClick={() => openBuilder(null)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi onlayn test
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}

      {builder && canManage && (
        <ExamBuilder
          key={builder.id ?? 'new'}
          groups={groups}
          editingId={builder.id}
          onClose={() => setBuilder(null)}
          onSaved={async () => {
            setBuilder(null);
            await reload();
          }}
        />
      )}

      {taking && (
        <ExamTaker
          assignmentId={taking.id}
          title={taking.title}
          studentId={isParent ? targetStudentId : null}
          readOnly={isParent}
          onClose={async (changed) => {
            setTaking(null);
            if (changed) await reload();
          }}
        />
      )}

      {resultsFor && (
        <ExamResults assignmentId={resultsFor.id} title={resultsFor.title} onClose={() => setResultsFor(null)} />
      )}

      {/* Ustoz uchun yaratish formasi */}
      {showForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-5 animate-fade-in-up"
        >
          {editing && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-warning-soft border border-warning-line text-sm text-warning-ink">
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
                  ? 'bg-primary text-white'
                  : 'bg-surface-3 text-fg-2'
              }`}
            >
              Uy vazifasi (Fayl / Matn / Audio)
            </button>
            <button
              type="button"
              disabled={!!editing}
              onClick={() => openBuilder(null)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                type === 'QUIZ'
                  ? 'bg-primary text-white'
                  : 'bg-surface-3 text-fg-2'
              }`}
            >
              Onlayn Test (Avto-baholash)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Guruh *
              </label>
              <select aria-label="Guruh"
                required
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border text-sm bg-surface"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.course.name})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Sarlavha *
              </label>
              <input aria-label="Sarlavha"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Masalan: Unit 4 — Listening & Essay"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-fg-2 mb-1">
                  Muddat (deadline)
                </label>
                <input aria-label="Muddat (deadline)"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-fg-2 mb-1">
              Vazifa sharti / ko&apos;rsatma
            </label>
            <textarea aria-label="Vazifa sharti / ko'rsatma"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="O'quvchilar nima qilishi kerakligini yozing..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Havola (YouTube, Drive, GitHub — ixtiyoriy)
              </label>
              <input aria-label="Havola (YouTube, Drive, GitHub — ixtiyoriy)"
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Fayl biriktirish (rasm, PDF, MP3 audio, Word — max 5 MB)
              </label>
              <input ref={fileRef} type="file" className="text-xs text-fg-2 mt-1" />
              {editing?.attachmentName && (
                <label className="mt-2 flex items-center gap-2 text-xs text-fg-2">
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

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60"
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
        <EmptyState className="bg-surface border border-border rounded-2xl shadow-card" title={<>Hali vazifalar yoki testlar joylanmagan.</>} />
      ) : (
        <div className="space-y-4">
          {assignments.map((a) => {
            const sub = a.mySubmission;
            return (
              <div
                key={a.id}
                className="bg-surface p-5 rounded-2xl border border-border shadow-sm space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          a.type === 'QUIZ'
                            ? 'bg-primary-soft text-primary-ink'
                            : 'bg-primary-soft text-primary-ink'
                        }`}
                      >
                        {a.type === 'QUIZ'
                          ? `Onlayn test (${a.questionCount ?? a.questions.length} savol)`
                          : 'Uy vazifasi'}
                      </span>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-surface-3 text-fg-2">
                        {a.group.name} &bull; {a.group.course.name}
                      </span>
                      {a.dueDate && (
                        <span className="text-xs text-warning-ink bg-warning-soft px-2.5 py-0.5 rounded-full">
                          Muddat: {a.dueDate}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-fg text-base mt-2">
                      {a.title}
                    </h3>
                    <p className="text-xs text-muted">Ustoz: {a.group.teacher?.fullName ?? a.teacher.fullName}</p>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2">
                      {a.type === 'QUIZ' ? (
                        <button
                          type="button"
                          onClick={() => setResultsFor(a)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary-soft hover:bg-primary-soft text-primary-ink text-xs font-semibold cursor-pointer"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          Natijalar ({a.submissions?.length || 0})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId((prev) => (prev === a.id ? null : a.id))
                          }
                          className="px-3.5 py-1.5 rounded-xl bg-surface-3 hover:bg-surface-4 text-fg-2 text-xs font-semibold cursor-pointer"
                        >
                          Javoblar ({a.submissions?.length || 0})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(a)}
                        className="p-1.5 text-muted hover:text-primary-ink cursor-pointer"
                        title="Tahrirlash"
                        aria-label="Tahrirlash"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving(a)}
                        className="p-1.5 text-muted hover:text-danger-ink cursor-pointer"
                        title="O'chirish"
                        aria-label="O'chirish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {a.description && (
                  <p className="text-sm text-fg-2 whitespace-pre-line">
                    {a.description}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {a.attachmentName && (
                    <a
                      href={`/api/files/assignment/${a.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-ink bg-primary-soft px-3 py-1.5 rounded-lg hover:bg-primary-soft"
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
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-ink bg-primary-soft px-3 py-1.5 rounded-lg hover:bg-primary-soft"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Havolani ochish
                    </a>
                  )}
                </div>

                {/* O'quvchi / Ota-ona natijasi va topshirish */}
                {!canManage && (
                  <div className="pt-3 border-t border-border-subtle space-y-3">
                    {sub && (
                      <div className="p-3.5 rounded-xl bg-success-soft/70 border border-success-line text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-success-ink flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            Topshirilgan
                          </span>
                          <div className="flex items-center gap-2">
                            {sub.quizTotalCount !== null && (
                              <span className="px-2.5 py-0.5 rounded-full bg-primary-soft text-primary-ink font-semibold">
                                Test: {sub.quizCorrectCount}/{sub.quizTotalCount}
                              </span>
                            )}
                            {sub.score !== null && (
                              <span className="px-2.5 py-0.5 rounded-full bg-primary text-white font-bold">
                                {sub.score}/10 ball
                              </span>
                            )}
                            {sub.homeworkGrade && (
                              <span className="px-2.5 py-0.5 rounded-full bg-success text-white font-semibold">
                                {HW_MAP[sub.homeworkGrade]}
                              </span>
                            )}
                          </div>
                        </div>
                        {sub.teacherComment && (
                          <p className="text-fg-2">
                            <strong>Ustoz izohi:</strong> {sub.teacherComment}
                          </p>
                        )}
                      </div>
                    )}

                    {a.type === 'QUIZ' && (
                      <button
                        type="button"
                        onClick={() => setTaking(a)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        {isParent ? "Natijalarni ko'rish" : sub ? 'Natija va urinishlar' : 'Testni ochish'}
                      </button>
                    )}

                    {!isParent && a.type !== 'QUIZ' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubmitId((prev) => (prev === a.id ? null : a.id));
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {sub ? 'Javobni yangilash' : 'Javob topshirish'}
                        </button>

                        {activeSubmitId === a.id && (
                          <div className="mt-3 p-4 rounded-xl bg-surface-2 border border-border space-y-3">
                              <div className="space-y-3">
                                <textarea aria-label="Javobingizni yozing"
                                  rows={3}
                                  value={answerText}
                                  onChange={(e) => setAnswerText(e.target.value)}
                                  placeholder="Javobingizni yozing..."
                                  className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-sm"
                                />
                                <input aria-label="Havola (GitHub, Google Docs — ixtiyoriy)"
                                  value={studentUrl}
                                  onChange={(e) => setStudentUrl(e.target.value)}
                                  placeholder="Havola (GitHub, Google Docs — ixtiyoriy)"
                                  className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-sm"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <label className="inline-flex items-center gap-2 text-xs text-fg-2">
                                    <Paperclip className="w-4 h-4" />
                                    <span>Fayl (daftar rasmi, PDF, audio — max 5 MB):</span>
                                    <input ref={studentFileRef} type="file" />
                                  </label>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleStudentSubmit(a)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-success hover:bg-success-hover text-white text-xs font-semibold cursor-pointer"
                                  >
                                    <Upload className="w-3.5 h-3.5" />
                                    Yuborish
                                  </button>
                                </div>
                              </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Ustoz uchun topshirilgan javoblar va baholash */}
                {canManage && expandedId === a.id && (
                  <div className="pt-3 border-t border-border-subtle space-y-3">
                    {(!a.submissions || a.submissions.length === 0) ? (
                      <p className="text-xs text-muted">Hali javob topshirilmagan.</p>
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
                            className="p-4 rounded-xl bg-surface-2 border border-border space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-sm text-fg">
                                {s.student?.fullName}
                              </span>
                              <div className="flex items-center gap-2 text-xs">
                                {s.quizTotalCount !== null && (
                                  <span className="px-2 py-0.5 rounded-full bg-primary-soft text-primary-ink font-semibold">
                                    Test: {s.quizCorrectCount}/{s.quizTotalCount}
                                  </span>
                                )}
                                <span className="text-muted">
                                  {new Date(s.submittedAt).toLocaleString('uz-UZ')}
                                </span>
                              </div>
                            </div>

                            {s.answerText && (
                              <p className="text-xs text-fg-2 bg-surface p-2.5 rounded-lg border border-border">
                                {s.answerText}
                              </p>
                            )}

                            <div className="flex flex-wrap gap-2">
                              {s.fileName && (
                                <a
                                  href={`/api/files/submission/${s.id}`}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-ink bg-primary-soft px-2.5 py-1 rounded-lg"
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
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-ink bg-primary-soft px-2.5 py-1 rounded-lg"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Havola
                                </a>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <select aria-label="Baho"
                                value={d.score}
                                onChange={(e) =>
                                  setGradeDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, score: e.target.value },
                                  }))
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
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
                                      : 'bg-surface border-border text-fg-2'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}

                              <input aria-label="Izoh"
                                value={d.teacherComment}
                                onChange={(e) =>
                                  setGradeDrafts((prev) => ({
                                    ...prev,
                                    [s.id]: { ...d, teacherComment: e.target.value },
                                  }))
                                }
                                placeholder="Izoh..."
                                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
                              />

                              <button
                                type="button"
                                disabled={gradingId === s.id}
                                onClick={() => handleGrade(a.id, s)}
                                className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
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
            <b className="text-fg">{removing?.title}</b> va unga topshirilgan barcha javoblar
            ({removing?.submissions?.length || 0} ta) butunlay o&apos;chiriladi.
          </>
        }
      />
    </div>
  );
}
