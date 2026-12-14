/**
 * Onlayn test (imtihon): bazaga murojaat qiluvchi qism. Sof mantiq `src/lib/exam.ts` da.
 *
 * Asosiy qoidalar:
 * - Har bir so'rov foydalanuvchining `centerId` si bilan cheklanadi. O'qituvchi faqat o'z
 *   guruhlarining testlarini ko'radi va tahrirlaydi.
 * - O'quvchi faqat o'z guruhidagi testni yechadi; ota-ona faqat bog'langan farzandining
 *   natijasini ko'radi (faqat o'qish).
 * - Baho faqat serverda, bazadagi savollar va saqlangan javoblardan hisoblanadi.
 * - Vaqt: urinish boshlanganda `startedAt` va `deadlineAt` yoziladi. Muddatdan (+30 s muhlat)
 *   keyin kelgan javob qabul qilinmaydi: urinish oxirgi avtosaqlangan javoblar bilan yakunlanadi.
 * - Har bir yakunlangan urinishdan keyin eng yaxshi natija `AssignmentSubmission` ga yoziladi
 *   (eski sahifalar, Telegram bot va AI vositalari shu yozuvni o'qiydi).
 */
import { Prisma, type Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { can, type Action } from '@/lib/permissions';
import { deleteCenterUpload } from '@/lib/uploads';
import { safeUrl } from '@/lib/validate';
import { isDateString } from '@/lib/dates';
import * as E from '@/lib/exam';

export interface ExamUser {
  id: string;
  role: Role;
  centerId: string;
}

type Fail = { ok: false; status: number; error: string };
export type SvcResult<T> = { ok: true; data: T } | Fail;
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const ok = <T>(data: T): SvcResult<T> => ({ ok: true, data });

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const AUDIO_MIMES = ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/webm'];

/** "Vazifalar va testlar" bo'limini boshqarish huquqi (rollar matritsasi) */
async function canManage(user: ExamUser, action: Action = 'edit') {
  return can(user, 'tests', action);
}

function manageWhere(user: ExamUser, id: string): Prisma.AssignmentWhereInput {
  return {
    id,
    centerId: user.centerId,
    type: 'QUIZ',
    ...(user.role === 'TEACHER' ? { group: { teacherId: user.id } } : {}),
  };
}

// ---------------------------------------------------------------------------
// Test ta'rifini o'qish
// ---------------------------------------------------------------------------

const defInclude = {
  sections: { orderBy: { orderIndex: 'asc' } },
  questions: { orderBy: { orderIndex: 'asc' } },
} satisfies Prisma.AssignmentInclude;

type AssignmentWithDef = Prisma.AssignmentGetPayload<{ include: typeof defInclude }>;

function toDef(a: AssignmentWithDef) {
  const sections: E.ExamSection[] = a.sections.map((s) => ({
    id: s.id,
    kind: (E.SECTION_KINDS as readonly string[]).includes(s.kind) ? (s.kind as E.SectionKind) : 'PLAIN',
    title: s.title,
    passage: s.passage,
    audioUrl: s.audioUrl,
    hasAudio: !!s.audioPath,
  }));
  const questions = a.questions.map((q) => E.questionFromRow(q));
  return { sections, questions };
}

async function loadAssignmentDef(id: string, centerId: string) {
  return prisma.assignment.findFirst({ where: { id, centerId, type: 'QUIZ' }, include: defInclude });
}

function parseAnswers(json: string | null | undefined): E.Answers {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as E.Answers) : {};
  } catch {
    return {};
  }
}

async function isLocked(assignmentId: string) {
  const [attempts, subs] = await Promise.all([
    prisma.quizAttempt.count({ where: { assignmentId } }),
    prisma.assignmentSubmission.count({ where: { assignmentId } }),
  ]);
  return attempts + subs > 0;
}

// ---------------------------------------------------------------------------
// Konstruktor: o'qish va saqlash
// ---------------------------------------------------------------------------

export async function getExamForEdit(user: ExamUser, id: string) {
  if (!(await canManage(user))) return fail(403, "Huquq yo'q");
  const a = await prisma.assignment.findFirst({ where: manageWhere(user, id), include: defInclude });
  if (!a) return fail(404, 'Test topilmadi');
  const { questions } = toDef(a);
  return ok({
    id: a.id,
    groupId: a.groupId,
    title: a.title,
    description: a.description,
    dueDate: a.dueDate,
    locked: await isLocked(a.id),
    settings: {
      timeLimitMin: a.timeLimitMin,
      shuffleQuestions: a.shuffleQuestions,
      shuffleOptions: a.shuffleOptions,
      attemptsAllowed: a.attemptsAllowed,
      passPercent: a.passPercent,
      showScore: a.showScore,
      showAnswers: a.showAnswers,
      availableFrom: a.availableFrom,
      availableTo: a.availableTo,
    },
    sections: a.sections.map((s) => ({
      key: s.id,
      kind: s.kind,
      title: s.title ?? '',
      passage: s.passage ?? '',
      audioUrl: s.audioUrl ?? '',
      audioPath: s.audioPath,
      audioName: s.audioName,
      audioMime: s.audioMime,
    })),
    questions: questions.map((q, i) => ({
      key: q.id,
      sectionKey: q.sectionId ?? null,
      kind: q.kind,
      text: q.text,
      points: q.points,
      explanation: q.explanation ?? '',
      options: (q.payload.options ?? []).map((o) => ({ text: o.text, correct: (q.payload.correct ?? []).includes(o.id) })),
      answer: q.payload.answer ?? null,
      accepted: (q.payload.accepted ?? []).join('\n'),
      pairs: (q.payload.pairs ?? []).map((p) => ({ left: p.left, right: p.right })),
      imagePath: a.questions[i].imagePath,
      imageMime: a.questions[i].imageMime,
    })),
  });
}

const STORED_RE = /^db:[a-z0-9]{10,40}$/;

async function checkStoredPath(centerId: string, path: unknown): Promise<string | null | 'bad'> {
  if (path === null || path === undefined || path === '') return null;
  const p = String(path);
  if (!STORED_RE.test(p)) return 'bad';
  const f = await prisma.storedFile.findFirst({ where: { id: p.slice(3), centerId }, select: { id: true } });
  return f ? p : 'bad';
}

interface SectionRow {
  key: string;
  kind: E.SectionKind;
  title: string | null;
  passage: string | null;
  audioUrl: string | null;
  audioPath: string | null;
  audioName: string | null;
  audioMime: string | null;
}

interface QuestionRow extends E.QuestionInput {
  sectionKey: string | null;
  imagePath: string | null;
  imageMime: string | null;
}

async function validateContent(
  centerId: string,
  body: Record<string, unknown>,
): Promise<SvcResult<{ sections: SectionRow[]; questions: QuestionRow[] }>> {
  const rawSections = Array.isArray(body.sections) ? body.sections : [];
  const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
  if (rawSections.length > E.LIMITS.sectionsMax) return fail(400, `Ko'pi bilan ${E.LIMITS.sectionsMax} ta bo'lim`);
  if (rawQuestions.length === 0) return fail(400, "Testga kamida 1 ta savol qo'shing");
  if (rawQuestions.length > E.LIMITS.questionsMax) return fail(400, `Ko'pi bilan ${E.LIMITS.questionsMax} ta savol`);

  const sections: SectionRow[] = [];
  const keys = new Set<string>();
  for (const [i, raw] of rawSections.entries()) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const key = String(s.key ?? '').slice(0, 60);
    if (!key || keys.has(key)) return fail(400, `${i + 1}-bo'lim: kalit noto'g'ri`);
    keys.add(key);
    const kindRaw = String(s.kind ?? 'PLAIN').toUpperCase();
    const kind = (E.SECTION_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as E.SectionKind) : 'PLAIN';
    const audioUrlRaw = String(s.audioUrl ?? '').trim();
    const audioUrl = audioUrlRaw ? safeUrl(audioUrlRaw) : null;
    if (audioUrlRaw && !audioUrl) return fail(400, `${i + 1}-bo'lim: audio havolasi noto'g'ri`);
    const audioPath = await checkStoredPath(centerId, s.audioPath);
    if (audioPath === 'bad') return fail(400, `${i + 1}-bo'lim: audio fayl topilmadi`);
    const audioMime = String(s.audioMime ?? '');
    sections.push({
      key,
      kind,
      title: String(s.title ?? '').trim().slice(0, 200) || null,
      passage: String(s.passage ?? '').trim().slice(0, E.LIMITS.passageMax) || null,
      audioUrl: kind === 'LISTENING' ? audioUrl : null,
      audioPath: kind === 'LISTENING' ? audioPath : null,
      audioName: kind === 'LISTENING' && audioPath ? String(s.audioName ?? 'audio').slice(0, 200) : null,
      audioMime: kind === 'LISTENING' && audioPath ? (AUDIO_MIMES.includes(audioMime) ? audioMime : 'audio/mpeg') : null,
    });
  }

  const questions: QuestionRow[] = [];
  for (const [i, raw] of rawQuestions.entries()) {
    const r = E.normalizeQuestionInput(raw, i + 1);
    if (!r.ok) return fail(400, r.error);
    const q = (raw ?? {}) as Record<string, unknown>;
    const sk = q.sectionKey === null || q.sectionKey === undefined || q.sectionKey === '' ? null : String(q.sectionKey);
    if (sk !== null && !keys.has(sk)) return fail(400, `${i + 1}-savol: bo'lim topilmadi`);
    const imagePath = await checkStoredPath(centerId, q.imagePath);
    if (imagePath === 'bad') return fail(400, `${i + 1}-savol: rasm topilmadi`);
    const imageMime = String(q.imageMime ?? '');
    questions.push({
      ...r.value,
      sectionKey: sk,
      imagePath,
      imageMime: imagePath ? (IMAGE_MIMES.includes(imageMime) ? imageMime : 'image/png') : null,
    });
  }
  return ok({ sections, questions });
}

function legacyColumns(q: E.QuestionInput) {
  const empty = { optionA: '', optionB: '', optionC: '', optionD: '', correctOption: '' };
  if (q.kind !== 'SINGLE' || (q.payload.options?.length ?? 0) > 4) return empty;
  const opts = q.payload.options ?? [];
  return {
    optionA: opts[0]?.text ?? '-',
    optionB: opts[1]?.text ?? '-',
    optionC: opts[2]?.text ?? '-',
    optionD: opts[3]?.text ?? '-',
    correctOption: q.payload.correct?.[0] ?? '',
  };
}

/** Testni yaratish (id yo'q) yoki tahrirlash */
export async function saveExam(user: ExamUser, body: Record<string, unknown>, id?: string) {
  if (!(await canManage(user, id ? 'edit' : 'create'))) return fail(403, "Sizda test yaratish huquqi yo'q");
  const centerId = user.centerId;

  let current: { id: string; groupId: string; locked: boolean; files: string[] } | null = null;
  if (id) {
    const a = await prisma.assignment.findFirst({
      where: manageWhere(user, id),
      select: {
        id: true,
        groupId: true,
        sections: { select: { audioPath: true } },
        questions: { select: { imagePath: true } },
      },
    });
    if (!a) return fail(404, 'Test topilmadi');
    current = {
      id: a.id,
      groupId: a.groupId,
      locked: await isLocked(a.id),
      files: [...a.sections.map((s) => s.audioPath), ...a.questions.map((q) => q.imagePath)].filter(
        (p): p is string => !!p,
      ),
    };
  }

  const title = String(body.title ?? '').trim().slice(0, 300);
  if (!title) return fail(400, 'Test sarlavhasini kiriting');
  const description = String(body.description ?? '').trim().slice(0, 5000) || null;
  const dueDate = isDateString(body.dueDate) ? body.dueDate : null;
  const groupId = String(body.groupId ?? current?.groupId ?? '');
  const settings = E.normalizeSettings(body.settings);
  if (!settings.ok) return fail(400, settings.error);

  if (!current || groupId !== current.groupId) {
    const group = await prisma.group.findFirst({
      where: { id: groupId, centerId, ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}) },
      select: { id: true },
    });
    if (!group) return fail(404, 'Guruh topilmadi');
    if (current?.locked) return fail(400, "Topshiriqlar bor testni boshqa guruhga ko'chirib bo'lmaydi");
  }

  const same = await prisma.assignment.findFirst({
    where: {
      centerId,
      groupId,
      title: { equals: title, mode: 'insensitive' },
      ...(current ? { id: { not: current.id } } : {}),
    },
    select: { id: true },
  });
  if (same) return fail(409, `Bu guruhda "${title}" nomli vazifa allaqachon mavjud`);

  const wantsContent = !current || Array.isArray(body.questions);
  if (current?.locked && Array.isArray(body.questions)) {
    return fail(400, "Testni o'quvchilar yechgan — savollarni endi o'zgartirib bo'lmaydi");
  }
  let content: { sections: SectionRow[]; questions: QuestionRow[] } | null = null;
  if (wantsContent) {
    const v = await validateContent(centerId, body);
    if (!v.ok) return v;
    content = v.data;
  }

  const s = settings.value;
  const fields = {
    groupId,
    title,
    description,
    dueDate,
    timeLimitMin: s.timeLimitMin,
    shuffleQuestions: s.shuffleQuestions,
    shuffleOptions: s.shuffleOptions,
    attemptsAllowed: s.attemptsAllowed,
    passPercent: s.passPercent,
    showScore: s.showScore,
    showAnswers: s.showAnswers,
    availableFrom: s.availableFrom,
    availableTo: s.availableTo,
  };

  const saved = await prisma.$transaction(async (tx) => {
    const a = current
      ? await tx.assignment.update({ where: { id: current.id }, data: fields, select: { id: true } })
      : await tx.assignment.create({
          data: { ...fields, centerId, teacherId: user.id, type: 'QUIZ' },
          select: { id: true },
        });
    if (content) {
      if (current) {
        await tx.quizQuestion.deleteMany({ where: { assignmentId: a.id, centerId } });
        await tx.quizSection.deleteMany({ where: { assignmentId: a.id, centerId } });
      }
      const keyToId = new Map<string, string>();
      for (const [i, sec] of content.sections.entries()) {
        const created = await tx.quizSection.create({
          data: {
            centerId,
            assignmentId: a.id,
            orderIndex: i,
            kind: sec.kind,
            title: sec.title,
            passage: sec.passage,
            audioUrl: sec.audioUrl,
            audioPath: sec.audioPath,
            audioName: sec.audioName,
            audioMime: sec.audioMime,
          },
          select: { id: true },
        });
        keyToId.set(sec.key, created.id);
      }
      await tx.quizQuestion.createMany({
        data: content.questions.map((q, i) => ({
          centerId,
          assignmentId: a.id,
          orderIndex: i,
          questionText: q.text,
          ...legacyColumns(q),
          kind: q.kind,
          payloadJson: JSON.stringify(q.payload),
          points: q.points,
          explanation: q.explanation,
          sectionId: q.sectionKey ? (keyToId.get(q.sectionKey) ?? null) : null,
          imagePath: q.imagePath,
          imageMime: q.imageMime,
        })),
      });
    }
    return a;
  });

  // Endi ishlatilmaydigan rasm/audio fayllarni o'chirish
  if (current && content) {
    const keep = new Set([
      ...content.sections.map((x) => x.audioPath),
      ...content.questions.map((x) => x.imagePath),
    ]);
    await deleteUnreferencedExamMedia(centerId, current.files.filter((p) => !keep.has(p)));
  }
  return ok({ id: saved.id });
}

/** Test rasm/audio fayllarini o'chirish: boshqa savol yoki bo'lim hali ishlatayotgan fayl qoladi */
export async function deleteUnreferencedExamMedia(centerId: string, paths: (string | null | undefined)[]) {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  for (const p of unique) {
    const [q, s] = await Promise.all([
      prisma.quizQuestion.count({ where: { centerId, imagePath: p } }),
      prisma.quizSection.count({ where: { centerId, audioPath: p } }),
    ]);
    if (q + s === 0) await deleteCenterUpload(centerId, p);
  }
}

// ---------------------------------------------------------------------------
// Urinishni yakunlash va natijani AssignmentSubmission ga yozish
// ---------------------------------------------------------------------------

type AttemptRow = Prisma.QuizAttemptGetPayload<object>;

async function syncSubmission(tx: Prisma.TransactionClient, centerId: string, assignmentId: string, studentId: string) {
  const attempts = await tx.quizAttempt.findMany({
    where: { assignmentId, studentId, status: 'SUBMITTED' },
    select: { id: true, percent: true, score: true, submittedAt: true, correctCount: true, totalCount: true, answersJson: true },
  });
  const best = E.bestAttempt(attempts);
  if (!best) return;
  const percent = best.percent ?? 0;
  const data = {
    quizAnswersJson: best.answersJson,
    quizCorrectCount: best.correctCount,
    quizTotalCount: best.totalCount,
    score: E.scoreTo10(percent),
    homeworkGrade: E.gradeLabelFromPercent(percent),
    submittedAt: best.submittedAt ?? new Date(),
    gradedAt: new Date(),
  };
  await tx.assignmentSubmission.upsert({
    where: { assignmentId_studentId: { assignmentId, studentId } },
    update: data,
    create: { ...data, centerId, assignmentId, studentId },
  });
}

async function finalizeAttempt(
  attempt: AttemptRow,
  def: { questions: E.ExamQuestion[]; passPercent: number | null },
  answers: E.Answers,
  autoFinished: boolean,
  now: Date,
) {
  const clean = E.sanitizeAnswers(def.questions, answers);
  const result = E.gradeExam(def.questions, clean, def.passPercent);
  const submittedAt = autoFinished && attempt.deadlineAt && attempt.deadlineAt < now ? attempt.deadlineAt : now;
  await prisma.$transaction(async (tx) => {
    // Atomik: faqat hali yakunlanmagan urinish yangilanadi (ikki marta topshirishdan himoya)
    const claimed = await tx.quizAttempt.updateMany({
      where: { id: attempt.id, status: 'IN_PROGRESS' },
      data: {
        status: 'SUBMITTED',
        submittedAt,
        autoFinished,
        answersJson: JSON.stringify(clean),
        resultJson: JSON.stringify(result.questions),
        score: result.score,
        maxScore: result.maxScore,
        percent: result.percent,
        passed: result.passed,
        correctCount: result.correctCount,
        totalCount: result.totalCount,
      },
    });
    if (claimed.count === 0) return;
    await syncSubmission(tx, attempt.centerId, attempt.assignmentId, attempt.studentId);
  });
}

/** Muddati (+muhlat) o'tgan, hali ochiq urinishlarni saqlangan javoblar bilan yakunlash */
async function finishExpired(assignment: AssignmentWithDef, studentId?: string) {
  const now = new Date();
  const expired = await prisma.quizAttempt.findMany({
    where: {
      assignmentId: assignment.id,
      status: 'IN_PROGRESS',
      deadlineAt: { lt: new Date(now.getTime() - E.SUBMIT_GRACE_MS) },
      ...(studentId ? { studentId } : {}),
    },
  });
  if (!expired.length) return;
  const { questions } = toDef(assignment);
  for (const at of expired) {
    await finalizeAttempt(at, { questions, passPercent: assignment.passPercent }, parseAnswers(at.answersJson), true, now);
  }
}

// ---------------------------------------------------------------------------
// O'quvchi / ota-ona: test holati
// ---------------------------------------------------------------------------

async function resolveViewerStudent(user: ExamUser, requested: string | null): Promise<SvcResult<string>> {
  if (user.role === 'STUDENT') return ok(user.id);
  if (user.role === 'PARENT') {
    const links = await prisma.parentStudent.findMany({
      where: { centerId: user.centerId, parentId: user.id },
      select: { studentId: true },
    });
    if (!links.length) return fail(404, 'Farzand topilmadi');
    const allowed = new Set(links.map((l) => l.studentId));
    if (requested && !allowed.has(requested)) return fail(403, "Huquq yo'q");
    return ok(requested ?? links[0].studentId);
  }
  return fail(403, "Bu sahifa o'quvchi va ota-onalar uchun");
}

function publicAttempt(at: AttemptRow, showScore: boolean) {
  return {
    id: at.id,
    attemptNo: at.attemptNo,
    status: at.status,
    startedAt: at.startedAt,
    deadlineAt: at.deadlineAt,
    submittedAt: at.submittedAt,
    autoFinished: at.autoFinished,
    score: showScore ? at.score : null,
    maxScore: showScore ? at.maxScore : null,
    percent: showScore ? at.percent : null,
    passed: showScore ? at.passed : null,
  };
}

export async function getStudentExamState(user: ExamUser, assignmentId: string, requestedStudentId: string | null) {
  const who = await resolveViewerStudent(user, requestedStudentId);
  if (!who.ok) return who;
  const studentId = who.data;
  const a = await loadAssignmentDef(assignmentId, user.centerId);
  if (!a) return fail(404, 'Test topilmadi');
  const [enrolled, legacy] = await Promise.all([
    prisma.groupStudent.findFirst({ where: { centerId: user.centerId, groupId: a.groupId, studentId }, select: { id: true } }),
    prisma.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId: a.id, studentId } },
      select: { quizCorrectCount: true, quizTotalCount: true, submittedAt: true },
    }),
  ]);
  await finishExpired(a, studentId);
  const attempts = await prisma.quizAttempt.findMany({
    where: { assignmentId: a.id, studentId },
    orderBy: { attemptNo: 'asc' },
  });
  if (!enrolled && attempts.length === 0) return fail(404, 'Test topilmadi');

  const now = new Date();
  const submitted = attempts.filter((x) => x.status === 'SUBMITTED');
  // Eski oqimda (urinishlarsiz) topshirilgan test bitta urinish hisoblanadi
  const legacyUsed = legacy && attempts.length === 0 ? 1 : 0;
  const used = submitted.length + legacyUsed;
  const inProgress = attempts.find((x) => x.status === 'IN_PROGRESS') ?? null;
  const avail = E.availability(now, a.availableFrom, a.availableTo);
  const { questions } = toDef(a);

  let reason: string | null = null;
  if (user.role !== 'STUDENT') reason = 'readonly';
  else if (!enrolled) reason = 'Siz bu guruhda emassiz';
  else if (questions.length === 0) reason = "Testda savollar yo'q";
  else if (avail === 'NOT_YET') reason = 'Test hali ochilmagan';
  else if (avail === 'CLOSED') reason = 'Test yopilgan';
  else if (!E.canStartNewAttempt(used, a.attemptsAllowed)) reason = 'Urinishlar soni tugagan';

  return ok({
    studentId,
    serverNow: now,
    availability: avail,
    exam: {
      id: a.id,
      title: a.title,
      description: a.description,
      timeLimitMin: a.timeLimitMin,
      attemptsAllowed: a.attemptsAllowed,
      passPercent: a.passPercent,
      availableFrom: a.availableFrom,
      availableTo: a.availableTo,
      showScore: a.showScore,
      showAnswers: a.showAnswers,
      questionCount: questions.length,
      totalPoints: questions.reduce((s, q) => s + q.points, 0),
      sectionCount: a.sections.length,
    },
    attempts: attempts.map((x) => publicAttempt(x, a.showScore)),
    legacy: legacyUsed
      ? {
          correct: a.showScore ? legacy?.quizCorrectCount ?? null : null,
          total: legacy?.quizTotalCount ?? null,
          submittedAt: legacy?.submittedAt ?? null,
        }
      : null,
    attemptsUsed: used,
    attemptsLeft: E.attemptsLeft(used, a.attemptsAllowed),
    inProgressId: user.role === 'STUDENT' ? (inProgress?.id ?? null) : null,
    canStart: user.role === 'STUDENT' && (!!inProgress || reason === null),
    reason: inProgress && user.role === 'STUDENT' ? null : reason,
  });
}

function paperPayload(a: AssignmentWithDef, at: AttemptRow) {
  const { sections, questions } = toDef(a);
  const now = new Date();
  return {
    attemptId: at.id,
    attemptNo: at.attemptNo,
    status: at.status,
    title: a.title,
    description: a.description,
    startedAt: at.startedAt,
    deadlineAt: at.deadlineAt,
    serverNow: now,
    remainingSeconds: E.remainingSeconds(now, at.deadlineAt),
    answers: parseAnswers(at.answersJson),
    sections: E.buildPaper(sections, questions, {
      seed: at.seed,
      shuffleQuestions: a.shuffleQuestions,
      shuffleOptions: a.shuffleOptions,
    }),
  };
}

/** Yangi urinish boshlash yoki ochiq urinishni davom ettirish (faqat o'quvchi) */
export async function startAttempt(user: ExamUser, assignmentId: string) {
  if (user.role !== 'STUDENT') return fail(403, 'Testni faqat o\'quvchi yecha oladi');
  const a = await loadAssignmentDef(assignmentId, user.centerId);
  if (!a) return fail(404, 'Test topilmadi');
  const enrolled = await prisma.groupStudent.findFirst({
    where: { centerId: user.centerId, groupId: a.groupId, studentId: user.id },
    select: { id: true },
  });
  if (!enrolled) return fail(404, 'Test topilmadi');
  if (a.questions.length === 0) return fail(400, "Testda savollar yo'q");
  await finishExpired(a, user.id);

  const now = new Date();
  const avail = E.availability(now, a.availableFrom, a.availableTo);

  // Bir o'quvchi + bir test uchun boshlash ketma-ket bajariladi (advisory lock): bir vaqtda
  // yuborilgan ikki so'rov ikkita ochiq urinish yarata olmaydi.
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quiz-start:${a.id}:${user.id}`}))`;
    const all = await tx.quizAttempt.findMany({ where: { assignmentId: a.id, studentId: user.id } });
    const open = all.find((x) => x.status === 'IN_PROGRESS');
    if (open) return { attempt: open };
    if (avail === 'NOT_YET') return { error: fail(403, 'Test hali ochilmagan') };
    if (avail === 'CLOSED') return { error: fail(403, 'Test yopilgan') };
    const legacy = await tx.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId: a.id, studentId: user.id } },
      select: { id: true },
    });
    const legacyUsed = legacy && all.length === 0 ? 1 : 0;
    const used = all.filter((x) => x.status === 'SUBMITTED').length + legacyUsed;
    if (!E.canStartNewAttempt(used, a.attemptsAllowed)) return { error: fail(409, 'Urinishlar soni tugagan') };
    const attemptNo = Math.max(0, ...all.map((x) => x.attemptNo), legacyUsed) + 1;
    const created = await tx.quizAttempt.create({
      data: {
        centerId: user.centerId,
        assignmentId: a.id,
        studentId: user.id,
        attemptNo,
        seed: E.randomSeed(),
        startedAt: now,
        deadlineAt: E.computeDeadline(now, a.timeLimitMin, a.availableTo),
      },
    });
    return { attempt: created };
  });
  if ('error' in outcome && outcome.error) return outcome.error;
  return ok(paperPayload(a, outcome.attempt!));
}

// ---------------------------------------------------------------------------
// Urinish: ko'rish, avtosaqlash, topshirish
// ---------------------------------------------------------------------------

async function loadAttempt(attemptId: string, centerId: string) {
  const at = await prisma.quizAttempt.findFirst({ where: { id: attemptId, centerId } });
  if (!at) return null;
  const a = await loadAssignmentDef(at.assignmentId, centerId);
  if (!a) return null;
  return { at, a };
}

async function viewerAccess(user: ExamUser, at: AttemptRow, a: AssignmentWithDef): Promise<'student' | 'parent' | 'staff' | null> {
  if (user.role === 'STUDENT') return at.studentId === user.id ? 'student' : null;
  if (user.role === 'PARENT') {
    const link = await prisma.parentStudent.findFirst({
      where: { centerId: user.centerId, parentId: user.id, studentId: at.studentId },
      select: { id: true },
    });
    return link ? 'parent' : null;
  }
  if (!(await canManage(user))) return null;
  if (user.role === 'TEACHER') {
    const g = await prisma.group.findFirst({ where: { id: a.groupId, centerId: user.centerId, teacherId: user.id }, select: { id: true } });
    return g ? 'staff' : null;
  }
  return 'staff';
}

function reviewPayload(a: AssignmentWithDef, at: AttemptRow, staff: boolean) {
  const { sections, questions } = toDef(a);
  const showScore = staff || a.showScore;
  const showAnswers = staff || a.showAnswers;
  const answers = parseAnswers(at.answersJson);
  let qResults: E.QuestionResult[] = [];
  try {
    qResults = at.resultJson ? (JSON.parse(at.resultJson) as E.QuestionResult[]) : [];
  } catch {
    qResults = [];
  }
  const result: E.ExamResult | null = qResults.length
    ? {
        score: at.score ?? 0,
        maxScore: at.maxScore ?? 0,
        percent: at.percent ?? 0,
        passed: at.passed,
        correctCount: at.correctCount ?? 0,
        totalCount: at.totalCount ?? 0,
        questions: qResults,
      }
    : null;
  const review = E.buildReview(questions, answers, result, { showAnswers });
  const byId = new Map(review.map((r) => [r.id, r]));
  const known = new Set(sections.map((x) => x.id));
  const sectionOf = (q: E.ExamQuestion) => (q.sectionId && known.has(q.sectionId) ? q.sectionId : null);
  const groups = [
    { id: null as string | null, kind: 'PLAIN' as E.SectionKind, title: null as string | null },
    ...sections.map((x) => ({ id: x.id as string | null, kind: x.kind, title: x.title })),
  ];
  return {
    attempt: publicAttempt(at, showScore),
    title: a.title,
    showScore,
    showAnswers,
    passPercent: showScore ? a.passPercent : null,
    correctCount: showAnswers ? at.correctCount : null,
    totalCount: at.totalCount,
    sections: groups
      .map((g) => ({ ...g, questions: questions.filter((q) => sectionOf(q) === g.id).map((q) => byId.get(q.id)!) }))
      .filter((g) => g.questions.length > 0),
  };
}

export async function getAttemptView(user: ExamUser, attemptId: string) {
  const loaded = await loadAttempt(attemptId, user.centerId);
  if (!loaded) return fail(404, 'Urinish topilmadi');
  const { a } = loaded;
  let { at } = loaded;
  const access = await viewerAccess(user, at, a);
  if (!access) return fail(403, "Huquq yo'q");
  if (at.status === 'IN_PROGRESS') {
    await finishExpired(a, at.studentId);
    at = (await prisma.quizAttempt.findUnique({ where: { id: at.id } })) ?? at;
  }
  if (at.status === 'IN_PROGRESS') {
    if (access === 'student') return ok({ inProgress: true, paper: paperPayload(a, at) });
    return ok({ inProgress: true, attempt: publicAttempt(at, false) });
  }
  return ok({ inProgress: false, review: reviewPayload(a, at, access === 'staff') });
}

export async function autosaveAttempt(user: ExamUser, attemptId: string, rawAnswers: unknown) {
  if (user.role !== 'STUDENT') return fail(403, "Huquq yo'q");
  const loaded = await loadAttempt(attemptId, user.centerId);
  if (!loaded || loaded.at.studentId !== user.id) return fail(404, 'Urinish topilmadi');
  const { at, a } = loaded;
  if (at.status !== 'IN_PROGRESS') return fail(409, 'Urinish yakunlangan');
  const now = new Date();
  if (E.isPastDeadline(now, at.deadlineAt)) {
    await finishExpired(a, at.studentId);
    return fail(409, 'Vaqt tugadi, urinish yakunlandi');
  }
  const { questions } = toDef(a);
  const clean = E.sanitizeAnswers(questions, rawAnswers);
  await prisma.quizAttempt.updateMany({
    where: { id: at.id, status: 'IN_PROGRESS' },
    data: { answersJson: JSON.stringify(clean), savedAt: now },
  });
  return ok({ savedAt: now, remainingSeconds: E.remainingSeconds(now, at.deadlineAt) });
}

export async function submitAttempt(user: ExamUser, attemptId: string, rawAnswers: unknown) {
  if (user.role !== 'STUDENT') return fail(403, "Faqat o'quvchilar test topshira oladi");
  const loaded = await loadAttempt(attemptId, user.centerId);
  if (!loaded || loaded.at.studentId !== user.id) return fail(404, 'Urinish topilmadi');
  const { at, a } = loaded;
  if (at.status === 'IN_PROGRESS') {
    const now = new Date();
    const { questions } = toDef(a);
    const submitted =
      rawAnswers && typeof rawAnswers === 'object' ? E.sanitizeAnswers(questions, rawAnswers) : null;
    const { answers, autoFinished } = E.resolveSubmission({
      now,
      deadline: at.deadlineAt,
      submitted,
      saved: parseAnswers(at.answersJson),
    });
    await finalizeAttempt(at, { questions, passPercent: a.passPercent }, answers, autoFinished, now);
  }
  const fresh = await prisma.quizAttempt.findUnique({ where: { id: at.id } });
  if (!fresh) return fail(404, 'Urinish topilmadi');
  return ok({ review: reviewPayload(a, fresh, false), late: fresh.autoFinished });
}

// ---------------------------------------------------------------------------
// Ustoz / admin: natijalar jadvali
// ---------------------------------------------------------------------------

export async function getExamResults(user: ExamUser, assignmentId: string) {
  if (!(await canManage(user))) return fail(403, "Huquq yo'q");
  const exists = await prisma.assignment.findFirst({ where: manageWhere(user, assignmentId), select: { id: true } });
  if (!exists) return fail(404, 'Test topilmadi');
  const a = (await loadAssignmentDef(assignmentId, user.centerId))!;
  await finishExpired(a);

  const [members, attempts, legacySubs] = await Promise.all([
    prisma.groupStudent.findMany({
      where: { centerId: user.centerId, groupId: a.groupId },
      select: { student: { select: { id: true, fullName: true, phone: true } } },
    }),
    prisma.quizAttempt.findMany({
      where: { assignmentId: a.id, centerId: user.centerId },
      orderBy: { attemptNo: 'asc' },
      include: { student: { select: { id: true, fullName: true, phone: true } } },
    }),
    prisma.assignmentSubmission.findMany({
      where: { assignmentId: a.id, centerId: user.centerId },
      select: { studentId: true, quizCorrectCount: true, quizTotalCount: true, submittedAt: true },
    }),
  ]);

  const students = new Map<string, { id: string; fullName: string; phone: string | null }>();
  for (const m of members) students.set(m.student.id, m.student);
  for (const at of attempts) students.set(at.student.id, at.student);

  const rows = Array.from(students.values())
    .map((st) => {
      const mine = attempts.filter((x) => x.studentId === st.id);
      const done = mine.filter((x) => x.status === 'SUBMITTED');
      const best = E.bestAttempt(done);
      const leg = mine.length === 0 ? legacySubs.find((s) => s.studentId === st.id) : undefined;
      const legacyPercent =
        leg && leg.quizTotalCount ? Math.round(((leg.quizCorrectCount ?? 0) / leg.quizTotalCount) * 1000) / 10 : null;
      return {
        student: st,
        attemptsCount: done.length + (leg ? 1 : 0),
        inProgress: mine.some((x) => x.status === 'IN_PROGRESS'),
        best: best
          ? { attemptId: best.id, score: best.score, maxScore: best.maxScore, percent: best.percent, passed: best.passed }
          : leg
            ? {
                attemptId: null,
                score: leg.quizCorrectCount,
                maxScore: leg.quizTotalCount,
                percent: legacyPercent,
                passed: a.passPercent !== null && legacyPercent !== null ? legacyPercent >= a.passPercent : null,
              }
            : null,
        lastSubmittedAt: done.at(-1)?.submittedAt ?? leg?.submittedAt ?? null,
        attempts: mine.map((x) => publicAttempt(x, true)),
      };
    })
    .sort((x, y) => x.student.fullName.localeCompare(y.student.fullName));

  const scored = rows.filter((r) => r.best?.percent !== null && r.best?.percent !== undefined);
  return ok({
    exam: {
      id: a.id,
      title: a.title,
      passPercent: a.passPercent,
      attemptsAllowed: a.attemptsAllowed,
      timeLimitMin: a.timeLimitMin,
      questionCount: a.questions.length,
    },
    summary: {
      students: rows.length,
      finished: scored.length,
      averagePercent: scored.length
        ? Math.round((scored.reduce((s, r) => s + (r.best?.percent ?? 0), 0) / scored.length) * 10) / 10
        : null,
      passed: rows.filter((r) => r.best?.passed === true).length,
    },
    rows,
  });
}

/** Fayl yuklash uchun: rasm/audio media turini tekshirish */
export function mediaKindOf(mime: string): 'image' | 'audio' | null {
  if (IMAGE_MIMES.includes(mime)) return 'image';
  if (AUDIO_MIMES.includes(mime)) return 'audio';
  return null;
}

/** Savol rasmi yoki bo'lim audiosiga kirish huquqi (fayl yuklab olish yo'li uchun) */
export async function canViewExamMedia(user: ExamUser, assignmentId: string, groupId: string) {
  if (user.role === 'STUDENT') {
    // O'quvchi rasmni faqat testni boshlagandan keyin ko'radi
    const at = await prisma.quizAttempt.findFirst({ where: { assignmentId, studentId: user.id }, select: { id: true } });
    return !!at;
  }
  if (user.role === 'PARENT') {
    const links = await prisma.parentStudent.findMany({
      where: { centerId: user.centerId, parentId: user.id },
      select: { studentId: true },
    });
    const at = await prisma.quizAttempt.findFirst({
      where: { assignmentId, studentId: { in: links.map((l) => l.studentId) }, status: 'SUBMITTED' },
      select: { id: true },
    });
    return !!at;
  }
  if (!(await canManage(user))) return false;
  if (user.role === 'TEACHER') {
    const g = await prisma.group.findFirst({ where: { id: groupId, centerId: user.centerId, teacherId: user.id }, select: { id: true } });
    return !!g;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Faollik tarixi uchun qisqa holat (savollar matnisiz: soni va jami ball)
// ---------------------------------------------------------------------------

export async function examAuditSnapshot(centerId: string, id: string) {
  const a = await prisma.assignment.findFirst({
    where: { id, centerId },
    select: {
      title: true,
      description: true,
      groupId: true,
      dueDate: true,
      timeLimitMin: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      attemptsAllowed: true,
      passPercent: true,
      showScore: true,
      showAnswers: true,
      availableFrom: true,
      availableTo: true,
      questions: { select: { points: true } },
    },
  });
  if (!a) return null;
  const { questions, ...rest } = a;
  return {
    ...rest,
    questionCount: questions.length,
    totalPoints: questions.reduce((s, q) => s + (q.points ?? 1), 0),
  };
}
