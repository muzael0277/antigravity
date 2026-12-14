'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Download,
  FileSpreadsheet,
  Headphones,
  ImagePlus,
  LayoutList,
  Loader2,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { KIND_LABELS, SECTION_LABELS } from './ExamReview';

interface GroupOption {
  id: string;
  name: string;
  course: { name: string };
}

interface BSection {
  key: string;
  kind: string;
  title: string;
  passage: string;
  audioUrl: string;
  audioPath: string | null;
  audioName: string | null;
  audioMime: string | null;
}

interface BQuestion {
  key: string;
  sectionKey: string | null;
  kind: string;
  text: string;
  points: string;
  explanation: string;
  options: { text: string; correct: boolean }[];
  answer: boolean | null;
  accepted: string;
  pairs: { left: string; right: string }[];
  imagePath: string | null;
  imageMime: string | null;
  imageUrl: string | null;
}

interface ExamDef {
  id: string;
  groupId: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  locked: boolean;
  settings: {
    timeLimitMin: number | null;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    attemptsAllowed: number;
    passPercent: number | null;
    showScore: boolean;
    showAnswers: boolean;
    availableFrom: string | null;
    availableTo: string | null;
  };
  sections: (Omit<BSection, 'title' | 'passage' | 'audioUrl'> & { title: string; passage: string; audioUrl: string })[];
  questions: (Omit<BQuestion, 'points' | 'imageUrl'> & { points: number })[];
}

const KINDS = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT', 'FILL_BLANK', 'MATCHING'];
const input = 'w-full px-3 py-2 rounded-lg border border-border bg-surface text-sm outline-none focus:border-primary';

let seq = 0;
function newKey(prefix: string) {
  seq += 1;
  return `${prefix}${Math.random().toString(36).slice(2, 8)}${seq}`;
}

function emptyQuestion(sectionKey: string | null, kind = 'SINGLE'): BQuestion {
  return {
    key: newKey('q'),
    sectionKey,
    kind,
    text: '',
    points: '1',
    explanation: '',
    options: [
      { text: '', correct: false },
      { text: '', correct: false },
      { text: '', correct: false },
      { text: '', correct: false },
    ],
    answer: null,
    accepted: '',
    pairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    imagePath: null,
    imageMime: null,
    imageUrl: null,
  };
}

/** ISO vaqt -> datetime-local qiymati (brauzerning mahalliy vaqtida) */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function uploadMedia(file: File, kind: 'image' | 'audio') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', kind);
  try {
    const res = await fetch('/api/exams/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false as const, error: String(data.error || 'Yuklashda xatolik') };
    return { ok: true as const, path: String(data.path), name: String(data.name), mime: String(data.mime) };
  } catch {
    return { ok: false as const, error: 'Server bilan aloqa uzildi' };
  }
}

export default function ExamBuilder({
  groups,
  editingId,
  onClose,
  onSaved,
}: {
  groups: GroupOption[];
  editingId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [loading, setLoading] = useState(!!editingId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);

  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');

  const [timeLimitMin, setTimeLimitMin] = useState('30');
  const [attemptsAllowed, setAttemptsAllowed] = useState('1');
  const [passPercent, setPassPercent] = useState('60');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [showScore, setShowScore] = useState(true);
  const [showAnswers, setShowAnswers] = useState(true);
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableTo, setAvailableTo] = useState('');

  const [sections, setSections] = useState<BSection[]>([]);
  const [questions, setQuestions] = useState<BQuestion[]>(() => [emptyQuestion(null)]);
  const excelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editingId) return;
    let ignore = false;
    fetchJson<ExamDef & { error?: string }>(`/api/exams/${editingId}`).then(({ ok, data }) => {
      if (ignore) return;
      setLoading(false);
      if (!ok) {
        setError(data.error || "Testni yuklab bo'lmadi");
        return;
      }
      setLocked(data.locked);
      setGroupId(data.groupId);
      setTitle(data.title);
      setDescription(data.description ?? '');
      setDueDate(data.dueDate ?? '');
      const s = data.settings;
      setTimeLimitMin(s.timeLimitMin ? String(s.timeLimitMin) : '');
      setAttemptsAllowed(String(s.attemptsAllowed));
      setPassPercent(s.passPercent !== null ? String(s.passPercent) : '');
      setShuffleQuestions(s.shuffleQuestions);
      setShuffleOptions(s.shuffleOptions);
      setShowScore(s.showScore);
      setShowAnswers(s.showAnswers);
      setAvailableFrom(toLocalInput(s.availableFrom));
      setAvailableTo(toLocalInput(s.availableTo));
      setSections(data.sections);
      setQuestions(
        data.questions.map((q) => {
          const base = emptyQuestion(q.sectionKey, q.kind);
          return {
            ...base,
            ...q,
            key: q.key,
            points: String(q.points),
            options: q.options.length ? q.options : base.options,
            pairs: q.pairs.length ? q.pairs : base.pairs,
            imageUrl: q.imagePath ? `/api/files/quiz-image/${q.key}` : null,
          };
        }),
      );
    });
    return () => {
      ignore = true;
    };
  }, [editingId]);

  // --- savollar ---
  function patchQ(key: string, patch: Partial<BQuestion>) {
    setQuestions((prev) => prev.map((q) => (q.key === key ? { ...q, ...patch } : q)));
  }

  function moveQ(key: string, dir: -1 | 1) {
    setQuestions((prev) => {
      const idx = prev.findIndex((q) => q.key === key);
      const sk = prev[idx].sectionKey;
      let j = idx + dir;
      while (j >= 0 && j < prev.length && prev[j].sectionKey !== sk) j += dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  }

  // --- bo'limlar ---
  function addSection(kind: string) {
    const s: BSection = {
      key: newKey('s'),
      kind,
      title: kind === 'LISTENING' ? 'Listening' : kind === 'READING' ? 'Reading' : '',
      passage: '',
      audioUrl: '',
      audioPath: null,
      audioName: null,
      audioMime: null,
    };
    setSections((prev) => [...prev, s]);
    setQuestions((prev) => [...prev, emptyQuestion(s.key)]);
  }

  function patchS(key: string, patch: Partial<BSection>) {
    setSections((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  function moveS(key: string, dir: -1 | 1) {
    setSections((prev) => {
      const i = prev.findIndex((s) => s.key === key);
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  function removeS(key: string) {
    if (!window.confirm("Bo'lim va undagi savollar o'chirilsinmi?")) return;
    setSections((prev) => prev.filter((s) => s.key !== key));
    setQuestions((prev) => prev.filter((q) => q.sectionKey !== key));
  }

  async function handleExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError('');
    const fd = new FormData();
    fd.append('file', f);
    try {
      const res = await fetch('/api/assignments/import-quiz', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Excel'dan o'qishda xatolik");
      else if (Array.isArray(data.questions)) {
        const target = sections[0]?.key ?? null;
        const imported: BQuestion[] = data.questions.map(
          (q: { questionText: string; optionA: string; optionB: string; optionC: string; optionD: string; correctOption: string }) => ({
            ...emptyQuestion(target),
            text: q.questionText,
            options: (['A', 'B', 'C', 'D'] as const)
              .map((l) => ({ text: q[`option${l}`] === '-' ? '' : q[`option${l}`], correct: q.correctOption === l }))
              .filter((o, i) => i < 2 || o.text),
          }),
        );
        // Bo'sh boshlang'ich savol bo'lsa, uni almashtiramiz
        setQuestions((prev) => [...prev.filter((q) => q.text.trim()), ...imported]);
      }
    } catch {
      setError('Server bilan aloqa uzildi');
    }
    if (excelRef.current) excelRef.current.value = '';
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const body: Record<string, unknown> = {
      groupId,
      title,
      description,
      dueDate,
      settings: {
        timeLimitMin: timeLimitMin ? Number(timeLimitMin) : null,
        attemptsAllowed: attemptsAllowed === '' ? 1 : Number(attemptsAllowed),
        passPercent: passPercent === '' ? null : Number(passPercent),
        shuffleQuestions,
        shuffleOptions,
        showScore,
        showAnswers,
        availableFrom: fromLocalInput(availableFrom),
        availableTo: fromLocalInput(availableTo),
      },
    };
    if (!locked) {
      body.sections = sections.map((s) => ({
        key: s.key,
        kind: s.kind,
        title: s.title,
        passage: s.passage,
        audioUrl: s.audioUrl,
        audioPath: s.audioPath,
        audioName: s.audioName,
        audioMime: s.audioMime,
      }));
      body.questions = questions.map((q) => ({
        sectionKey: q.sectionKey,
        kind: q.kind,
        text: q.text,
        points: Number(q.points) || 1,
        explanation: q.explanation,
        options: q.options,
        answer: q.answer,
        accepted: q.accepted,
        pairs: q.pairs,
        imagePath: q.imagePath,
        imageMime: q.imageMime,
      }));
    }
    const r = editingId ? await sendJson(`/api/exams/${editingId}`, 'PATCH', body) : await sendJson('/api/exams', 'POST', body);
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onSaved();
  }

  const groupsForRender: { key: string | null; section: BSection | null }[] = [
    ...(questions.some((q) => !q.sectionKey) || sections.length === 0 ? [{ key: null, section: null }] : []),
    ...sections.map((s) => ({ key: s.key as string | null, section: s })),
  ];
  const totalPoints = questions.reduce((sum, q) => sum + (Number(q.points) || 1), 0);
  const qNumbers = new Map(
    groupsForRender.flatMap((g) => questions.filter((q) => q.sectionKey === g.key)).map((q, i) => [q.key, i + 1]),
  );

  if (loading) {
    return (
      <div className="bg-surface p-10 rounded-2xl border border-border flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-sm space-y-6 animate-fade-in-up">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-fg flex items-center gap-2">
          <LayoutList className="w-5 h-5 text-primary-ink" />
          {editingId ? 'Testni tahrirlash' : 'Yangi onlayn test'}
        </h2>
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-fg cursor-pointer">
          <X className="w-4 h-4" /> Yopish
        </button>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">{error}</div>}

      {/* Asosiy ma'lumotlar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Field label="Guruh *">
          <select required value={groupId} onChange={(e) => setGroupId(e.target.value)} className={input} disabled={locked}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.course.name})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sarlavha *">
          <input aria-label="Masalan: Unit 5 — Mock test" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: Unit 5 — Mock test" className={input} />
        </Field>
        <Field label="Muddat (deadline)">
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={input} />
        </Field>
      </div>
      <Field label="Ko'rsatma (ixtiyoriy)">
        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={input} />
      </Field>

      {/* Sozlamalar */}
      <div className="p-4 rounded-xl bg-surface-2 border border-border space-y-4">
        <h3 className="text-sm font-bold text-fg">Sozlamalar</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Field label="Vaqt (daqiqa, bo'sh = cheksiz)">
            <input type="number" min={0} max={600} value={timeLimitMin} onChange={(e) => setTimeLimitMin(e.target.value)} className={input} />
          </Field>
          <Field label="Urinishlar (0 = cheksiz)">
            <input type="number" min={0} max={100} value={attemptsAllowed} onChange={(e) => setAttemptsAllowed(e.target.value)} className={input} />
          </Field>
          <Field label="O'tish foizi (%)">
            <input type="number" min={0} max={100} value={passPercent} onChange={(e) => setPassPercent(e.target.value)} className={input} />
          </Field>
          <Field label="Ochiladi">
            <input type="datetime-local" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} className={input} />
          </Field>
          <Field label="Yopiladi">
            <input type="datetime-local" value={availableTo} onChange={(e) => setAvailableTo(e.target.value)} className={input} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-fg-2">
          <Check label="Savollarni aralashtirish" value={shuffleQuestions} onChange={setShuffleQuestions} />
          <Check label="Variantlarni aralashtirish" value={shuffleOptions} onChange={setShuffleOptions} />
          <Check label="Topshirgach ballni ko'rsatish" value={showScore} onChange={setShowScore} />
          <Check label="To'g'ri javoblar va izohlarni ko'rsatish" value={showAnswers} onChange={setShowAnswers} />
        </div>
      </div>

      {locked ? (
        <div className="p-3 rounded-xl bg-warning-soft border border-warning-line text-xs text-warning-ink">
          Bu testni o&apos;quvchilar yechgan, shuning uchun savollar va bo&apos;limlarni o&apos;zgartirib bo&apos;lmaydi
          (natijalar buzilmasligi uchun). Sarlavha, muddat va sozlamalarni o&apos;zgartirish mumkin.
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-fg">
              Savollar: {questions.length} ta · {totalPoints} ball
            </h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => addSection('LISTENING')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
                <Headphones className="w-3.5 h-3.5" /> Listening bo&apos;limi
              </button>
              <button type="button" onClick={() => addSection('READING')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
                <BookOpen className="w-3.5 h-3.5" /> Reading bo&apos;limi
              </button>
              <button type="button" onClick={() => addSection('PLAIN')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Oddiy bo&apos;lim
              </button>
              <a href="/api/excel/export?type=template&target=quiz" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-fg-2 hover:bg-surface-2">
                <Download className="w-3.5 h-3.5" /> Shablon (.xlsx)
              </a>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success-soft border border-success-line text-xs font-semibold text-success-ink cursor-pointer hover:bg-success-soft">
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel&apos;dan (A-D)
                <input ref={excelRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleExcel} />
              </label>
            </div>
          </div>

          {groupsForRender.map((g, gi) => {
            const s = g.section;
            const qs = questions.filter((q) => q.sectionKey === g.key);
            return (
              <div key={g.key ?? 'none'} className={s ? 'p-4 rounded-2xl border-2 border-primary-line space-y-4' : 'space-y-4'}>
                {s && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-primary-ink">
                        {gi + (groupsForRender[0].key === null ? 0 : 1)}-bo&apos;lim · {SECTION_LABELS[s.kind]}
                      </span>
                      <select aria-label="Bo'lim turi" value={s.kind} onChange={(e) => patchS(s.key, { kind: e.target.value })} className="px-2 py-1 rounded-lg border border-border text-xs bg-surface">
                        <option value="PLAIN">Oddiy</option>
                        <option value="LISTENING">Listening</option>
                        <option value="READING">Reading</option>
                      </select>
                      <div className="ml-auto flex items-center gap-1">
                        <IconBtn label="Yuqoriga" onClick={() => moveS(s.key, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
                        <IconBtn label="Pastga" onClick={() => moveS(s.key, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
                        <IconBtn label="Bo'limni o'chirish" onClick={() => removeS(s.key)} danger><Trash2 className="w-4 h-4" /></IconBtn>
                      </div>
                    </div>
                    <input aria-label="Bo'lim nomi" value={s.title} onChange={(e) => patchS(s.key, { title: e.target.value })} placeholder="Bo'lim nomi (masalan: Part 1)" className={input} />
                    {s.kind === 'LISTENING' && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input aria-label="Audio havolasi (https://...mp3, Drive, YouTube)" value={s.audioUrl} onChange={(e) => patchS(s.key, { audioUrl: e.target.value })} placeholder="Audio havolasi (https://...mp3, Drive, YouTube)" className={input} />
                        <div className="flex items-center gap-2 text-xs">
                          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
                            <Headphones className="w-3.5 h-3.5" /> Audio yuklash (5 MB)
                            <input
                              type="file"
                              accept="audio/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const r = await uploadMedia(f, 'audio');
                                if (!r.ok) setError(r.error);
                                else patchS(s.key, { audioPath: r.path, audioName: r.name, audioMime: r.mime });
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {s.audioPath && (
                            <span className="text-fg-2">
                              {s.audioName || 'audio'}{' '}
                              <button type="button" className="text-danger-ink hover:underline cursor-pointer" onClick={() => patchS(s.key, { audioPath: null, audioName: null, audioMime: null })}>
                                olib tashlash
                              </button>
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    <textarea aria-label="Bo'lim matni"
                      rows={s.kind === 'READING' ? 6 : 2}
                      value={s.passage}
                      onChange={(e) => patchS(s.key, { passage: e.target.value })}
                      placeholder={s.kind === 'READING' ? "O'qish uchun matn (passage)..." : "Bo'lim ko'rsatmasi (ixtiyoriy)"}
                      className={input}
                    />
                  </div>
                )}

                {qs.map((q) => (
                  <QuestionEditor
                    key={q.key}
                    q={q}
                    no={qNumbers.get(q.key) ?? 0}
                    sections={sections}
                    onPatch={(p) => patchQ(q.key, p)}
                    onMove={(d) => moveQ(q.key, d)}
                    onRemove={() => setQuestions((prev) => prev.filter((x) => x.key !== q.key))}
                    onError={setError}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setQuestions((prev) => [...prev, emptyQuestion(g.key)])}
                  className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                >
                  + Savol qo&apos;shish{s ? ` (${s.title || SECTION_LABELS[s.kind]})` : ''}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-border text-sm font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
          Bekor qilish
        </button>
        <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold disabled:opacity-60 cursor-pointer">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {editingId ? 'Saqlash' : 'Testni joylash'}
        </button>
      </div>
    </form>
  );
}

function QuestionEditor({
  q,
  no,
  sections,
  onPatch,
  onMove,
  onRemove,
  onError,
}: {
  q: BQuestion;
  no: number;
  sections: BSection[];
  onPatch: (p: Partial<BQuestion>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  onError: (e: string) => void;
}) {
  const blankCount = (q.text.match(/\{\{[^{}]*\}\}/g) || []).length;
  return (
    <div className="p-4 rounded-xl bg-surface-2 border border-border space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-fg-2">{no}-savol</span>
        <select aria-label="Savol turi" value={q.kind} onChange={(e) => onPatch({ kind: e.target.value })} className="px-2 py-1 rounded-lg border border-border text-xs bg-surface">
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        <label className="text-xs text-muted flex items-center gap-1">
          Ball
          <input type="number" min={1} max={100} value={q.points} onChange={(e) => onPatch({ points: e.target.value })} className="w-16 px-2 py-1 rounded-lg border border-border text-xs bg-surface" />
        </label>
        {sections.length > 0 && (
          <select
            value={q.sectionKey ?? ''}
            onChange={(e) => onPatch({ sectionKey: e.target.value || null })}
            className="px-2 py-1 rounded-lg border border-border text-xs bg-surface"
            aria-label="Bo'lim"
          >
            <option value="">Bo&apos;limsiz</option>
            {sections.map((s, i) => (
              <option key={s.key} value={s.key}>
                {s.title || `${i + 1}-bo'lim`}
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto flex items-center gap-1">
          <IconBtn label="Yuqoriga" onClick={() => onMove(-1)}><ArrowUp className="w-4 h-4" /></IconBtn>
          <IconBtn label="Pastga" onClick={() => onMove(1)}><ArrowDown className="w-4 h-4" /></IconBtn>
          <IconBtn label="Savolni o'chirish" onClick={onRemove} danger><Trash2 className="w-4 h-4" /></IconBtn>
        </div>
      </div>

      <textarea aria-label="Savol matni"
        rows={q.kind === 'FILL_BLANK' ? 3 : 2}
        value={q.text}
        onChange={(e) => onPatch({ text: e.target.value })}
        placeholder={q.kind === 'FILL_BLANK' ? 'Masalan: I {{am|\'m}} a {{student}}.' : 'Savol matni...'}
        className={input}
      />
      {q.kind === 'FILL_BLANK' && (
        <p className="text-[11px] text-muted">
          Bo&apos;sh joyni <code>{'{{javob}}'}</code> ko&apos;rinishida yozing; bir nechta to&apos;g&apos;ri javob:{' '}
          <code>{'{{am|\'m}}'}</code>. Topilgan bo&apos;sh joylar: <b>{blankCount}</b>
        </p>
      )}

      {(q.kind === 'SINGLE' || q.kind === 'MULTIPLE') && (
        <div className="space-y-2">
          {q.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type={q.kind === 'SINGLE' ? 'radio' : 'checkbox'}
                checked={o.correct}
                onChange={(e) =>
                  onPatch({
                    options: q.options.map((x, j) =>
                      q.kind === 'SINGLE' ? { ...x, correct: j === i } : j === i ? { ...x, correct: e.target.checked } : x,
                    ),
                  })
                }
                aria-label="To'g'ri javob"
                title="To'g'ri javob"
              />
              <input aria-label={`${String.fromCharCode(65 + i)} varianti`}
                value={o.text}
                onChange={(e) => onPatch({ options: q.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                placeholder={`${String.fromCharCode(65 + i)} varianti`}
                className={input}
              />
              {q.options.length > 2 && (
                <IconBtn label="Variantni o'chirish" onClick={() => onPatch({ options: q.options.filter((_, j) => j !== i) })} danger>
                  <X className="w-4 h-4" />
                </IconBtn>
              )}
            </div>
          ))}
          {q.options.length < 10 && (
            <button type="button" onClick={() => onPatch({ options: [...q.options, { text: '', correct: false }] })} className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer">
              + Variant
            </button>
          )}
          <p className="text-[11px] text-muted">
            {q.kind === 'SINGLE'
              ? "Bitta to'g'ri javobni belgilang."
              : "Barcha to'g'ri javoblarni belgilang. Qisman ball: (to'g'ri tanlangan − noto'g'ri tanlangan) / to'g'ri javoblar soni."}
          </p>
        </div>
      )}

      {q.kind === 'TRUE_FALSE' && (
        <div className="flex gap-2">
          {[true, false].map((v) => (
            <button
              key={String(v)}
              type="button"
              onClick={() => onPatch({ answer: v })}
              className={`px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                q.answer === v ? 'border-success bg-success-soft text-success-ink' : 'border-border bg-surface text-fg-2'
              }`}
            >
              {v ? "To'g'ri" : "Noto'g'ri"}
            </button>
          ))}
        </div>
      )}

      {q.kind === 'SHORT' && (
        <div>
          <textarea aria-label="Qabul qilinadigan javoblar" rows={2} value={q.accepted} onChange={(e) => onPatch({ accepted: e.target.value })} placeholder={'Qabul qilinadigan javoblar, har biri yangi qatorda\nToshkent\nTashkent'} className={input} />
          <p className="text-[11px] text-muted mt-1">Katta-kichik harf va ortiqcha bo&apos;sh joylar hisobga olinmaydi.</p>
        </div>
      )}

      {q.kind === 'MATCHING' && (
        <div className="space-y-2">
          {q.pairs.map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <input aria-label="Chap tomon" value={p.left} onChange={(e) => onPatch({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)) })} placeholder="Chap tomon" className={input} />
              <span className="text-muted">→</span>
              <input aria-label="O'ng tomon (to'g'ri juft)" value={p.right} onChange={(e) => onPatch({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)) })} placeholder="O'ng tomon (to'g'ri juft)" className={input} />
              {q.pairs.length > 2 && (
                <IconBtn label="Juftni o'chirish" onClick={() => onPatch({ pairs: q.pairs.filter((_, j) => j !== i) })} danger>
                  <X className="w-4 h-4" />
                </IconBtn>
              )}
            </div>
          ))}
          {q.pairs.length < 20 && (
            <button type="button" onClick={() => onPatch({ pairs: [...q.pairs, { left: '', right: '' }] })} className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer">
              + Juft
            </button>
          )}
          <p className="text-[11px] text-muted">O&apos;quvchiga o&apos;ng tomon aralashtirib ko&apos;rsatiladi. Qisman ball: to&apos;g&apos;ri juftlar ulushi.</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
        <textarea aria-label="Izoh (topshirgandan keyin ko'rsatiladi, ixtiyoriy)" rows={1} value={q.explanation} onChange={(e) => onPatch({ explanation: e.target.value })} placeholder="Izoh (topshirgandan keyin ko'rsatiladi, ixtiyoriy)" className={input} />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5" /> {q.imagePath ? 'Rasmni almashtirish' : 'Rasm qo\'shish'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const r = await uploadMedia(f, 'image');
                if (!r.ok) onError(r.error);
                else onPatch({ imagePath: r.path, imageMime: r.mime, imageUrl: URL.createObjectURL(f) });
                e.target.value = '';
              }}
            />
          </label>
          {q.imagePath && (
            <>
              {q.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={q.imageUrl} alt="" className="h-12 rounded border border-border" />
              )}
              <button type="button" onClick={() => onPatch({ imagePath: null, imageMime: null, imageUrl: null })} className="text-danger-ink hover:underline cursor-pointer">
                olib tashlash
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-fg-2 mb-1">{label}</span>
      {children}
    </label>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function IconBtn({
  label,
  onClick,
  children,
  danger,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`p-1.5 rounded-lg text-muted cursor-pointer ${danger ? 'hover:text-danger-ink' : 'hover:text-fg-2'} hover:bg-surface`}
    >
      {children}
    </button>
  );
}
