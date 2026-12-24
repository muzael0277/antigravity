import { onExamResults } from '@/lib/messages';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { botForCenter, escapeHtml, notifyUsers, studentAndParentIds } from './telegram';
import {
  computeResult,
  examStats,
  rankResults,
  resultMessage,
  validateScore,
  type ScoreMap,
} from './score-exam-core';

/**
 * Ko'p mezonli imtihonlar servisi. Mavjud onlayn testlarga (Assignment/QuizAttempt) tegmaydi.
 * Markaz doim sessiyadan; o'qituvchi faqat o'z guruhlarining imtihonlarini ko'radi va yozadi.
 */

export interface Actor {
  id: string;
  role: string;
  centerId: string;
}

export const examWhere = (actor: Actor): Prisma.ScoredExamWhereInput => ({
  centerId: actor.centerId,
  ...(actor.role === 'TEACHER' ? { OR: [{ group: { teacherId: actor.id } }, { examinerId: actor.id }] } : {}),
});

const EXAM_INCLUDE = {
  criteria: { orderBy: { position: 'asc' as const } },
  group: { select: { id: true, name: true, teacherId: true } },
  examiner: { select: { id: true, fullName: true } },
} satisfies Prisma.ScoredExamInclude;

/** Markazning faol o'qituvchisimi (nazoratchi sifatida tayinlash uchun) */
export async function isCenterTeacher(centerId: string, id: string) {
  return !!(await prisma.user.findFirst({ where: { id, centerId, role: 'TEACHER', isActive: true }, select: { id: true } }));
}

export async function loadExam(actor: Actor, id: string) {
  return prisma.scoredExam.findFirst({ where: { id, ...examWhere(actor) }, include: EXAM_INCLUDE });
}
export type LoadedExam = NonNullable<Awaited<ReturnType<typeof loadExam>>>;

const asScores = (v: unknown): ScoreMap => {
  const out: ScoreMap = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'number') out[k] = x;
  }
  return out;
};

/** Guruh o'quvchilari + natijasi bor o'quvchilar (guruhdan chiqqan bo'lsa ham natijasi yo'qolmaydi) */
export async function buildSheet(exam: LoadedExam) {
  const [members, results] = await Promise.all([
    exam.groupId
      ? prisma.groupStudent.findMany({ where: { groupId: exam.groupId, centerId: exam.centerId }, select: { studentId: true } })
      : Promise.resolve([] as { studentId: string }[]),
    prisma.scoredExamResult.findMany({ where: { examId: exam.id } }),
  ]);
  const ids = [...new Set([...members.map((m) => m.studentId), ...results.map((r) => r.studentId)])];
  const students = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids }, centerId: exam.centerId, role: 'STUDENT' },
        select: { id: true, fullName: true, studentCode: true, phone: true },
        orderBy: { fullName: 'asc' },
      })
    : [];
  const byStudent = new Map(results.map((r) => [r.studentId, r]));
  const refs = exam.criteria.map((c) => ({ id: c.id, maxPoints: c.maxPoints, weight: c.weight }));
  const rows = students.map((s) => {
    const r = byStudent.get(s.id);
    const scores = asScores(r?.scores);
    const res = computeResult(refs, scores, exam.passingPercent);
    return {
      studentId: s.id,
      fullName: s.fullName,
      studentCode: s.studentCode,
      scores,
      note: r?.note ?? null,
      notifiedAt: r?.notifiedAt ?? null,
      ...res,
    };
  });
  const ranked = rankResults(rows).sort(
    (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.fullName.localeCompare(b.fullName)
  );
  return { rows: ranked, stats: examStats(refs, rows) };
}

export interface ResultEntry {
  studentId: string;
  scores?: Record<string, unknown>;
  note?: string | null;
}

/** Ruxsat berilgan o'quvchilar: guruhli imtihonda guruh a'zolari (yoki natijasi bor), aks holda markazning o'quvchilari */
async function allowedStudentIds(exam: LoadedExam, ids: string[]): Promise<Set<string>> {
  const found = await prisma.user.findMany({
    where: { id: { in: ids }, centerId: exam.centerId, role: 'STUDENT' },
    select: { id: true },
  });
  const inCenter = new Set(found.map((f) => f.id));
  if (!exam.groupId) return inCenter;
  const [members, have] = await Promise.all([
    prisma.groupStudent.findMany({ where: { groupId: exam.groupId, studentId: { in: ids } }, select: { studentId: true } }),
    prisma.scoredExamResult.findMany({ where: { examId: exam.id, studentId: { in: ids } }, select: { studentId: true } }),
  ]);
  const ok = new Set([...members.map((m) => m.studentId), ...have.map((h) => h.studentId)]);
  return new Set([...inCenter].filter((x) => ok.has(x)));
}

export type SaveOutcome = { ok: true; saved: number } | { ok: false; error: string; status: number };

/** Natijalarni saqlash: hammasi yoki hech narsa (tranzaksiya); qisman yangilash (yuborilmagan mezon saqlanib qoladi) */
export async function saveResults(exam: LoadedExam, entries: ResultEntry[]): Promise<SaveOutcome> {
  if (!Array.isArray(entries) || entries.length === 0) return { ok: false, error: "Natijalar ro'yxati bo'sh", status: 400 };
  if (entries.length > 1000) return { ok: false, error: "Bir so'rovda 1000 tagacha natija", status: 400 };
  const critById = new Map(exam.criteria.map((c) => [c.id, c]));
  const ids = [...new Set(entries.map((e) => e.studentId).filter((x): x is string => typeof x === 'string'))];
  if (ids.length !== entries.length) return { ok: false, error: "O'quvchi takrorlangan yoki ko'rsatilmagan", status: 400 };
  const allowed = await allowedStudentIds(exam, ids);
  const existing = await prisma.scoredExamResult.findMany({ where: { examId: exam.id, studentId: { in: ids } } });
  const existingBy = new Map(existing.map((e) => [e.studentId, e]));

  const writes: { studentId: string; scores: ScoreMap; note: string | null }[] = [];
  for (const e of entries) {
    if (!allowed.has(e.studentId)) return { ok: false, error: "O'quvchi bu imtihon uchun topilmadi", status: 404 };
    const prev = existingBy.get(e.studentId);
    const scores: ScoreMap = { ...asScores(prev?.scores) };
    for (const [cid, raw] of Object.entries(e.scores ?? {})) {
      const c = critById.get(cid);
      if (!c) return { ok: false, error: "Noma'lum mezon", status: 400 };
      const v = validateScore(raw, c.maxPoints);
      if (!v.ok) return { ok: false, error: `${c.name}: ${v.error}`, status: 400 };
      if (v.data === null) delete scores[cid];
      else scores[cid] = v.data;
    }
    const note = e.note === undefined ? (prev?.note ?? null) : typeof e.note === 'string' && e.note.trim() ? e.note.trim().slice(0, 500) : null;
    writes.push({ studentId: e.studentId, scores, note });
  }
  await prisma.$transaction(
    writes.map((w) =>
      prisma.scoredExamResult.upsert({
        where: { examId_studentId: { examId: exam.id, studentId: w.studentId } },
        create: { examId: exam.id, studentId: w.studentId, scores: w.scores as Prisma.InputJsonValue, note: w.note },
        update: { scores: w.scores as Prisma.InputJsonValue, note: w.note },
      })
    )
  );
  return { ok: true, saved: writes.length };
}

export interface ImportRowInput {
  line: number;
  studentCode: string;
  name: string;
  scores: Record<string, string>;
}

/** Excel qatorlarini o'quvchilarga moslab saqlaydi. Xato qatorlar o'tkazib yuboriladi va tavsiflanadi. */
export async function importResults(exam: LoadedExam, rows: ImportRowInput[]) {
  const errors: { line: number; error: string }[] = [];
  const sheet = await buildSheetStudents(exam);
  const byCode = new Map(sheet.filter((s) => s.studentCode).map((s) => [s.studentCode!.toLowerCase(), s.id]));
  const nameCount = new Map<string, number>();
  for (const s of sheet) nameCount.set(s.fullName.toLowerCase(), (nameCount.get(s.fullName.toLowerCase()) ?? 0) + 1);
  const byName = new Map(sheet.map((s) => [s.fullName.toLowerCase(), s.id]));
  const entries: ResultEntry[] = [];
  const used = new Set<string>();
  const critByName = new Map(exam.criteria.map((c) => [c.name.toLowerCase(), c]));
  for (const r of rows) {
    let id = r.studentCode ? byCode.get(r.studentCode.toLowerCase()) : undefined;
    if (!id && r.name) {
      if ((nameCount.get(r.name.toLowerCase()) ?? 0) > 1) {
        errors.push({ line: r.line, error: `Bir xil ismli o'quvchilar bor: ID (kod) ko'rsating` });
        continue;
      }
      id = byName.get(r.name.toLowerCase());
    }
    if (!id) {
      errors.push({ line: r.line, error: "O'quvchi topilmadi" });
      continue;
    }
    if (used.has(id)) {
      errors.push({ line: r.line, error: "O'quvchi faylda takrorlangan" });
      continue;
    }
    const scores: Record<string, unknown> = {};
    let bad = '';
    for (const [key, raw] of Object.entries(r.scores)) {
      const c = critByName.get(key);
      if (!c) continue;
      const v = validateScore(raw, c.maxPoints);
      if (!v.ok) {
        bad = `${c.name}: ${v.error}`;
        break;
      }
      scores[c.id] = v.data;
    }
    if (bad) {
      errors.push({ line: r.line, error: bad });
      continue;
    }
    used.add(id);
    entries.push({ studentId: id, scores });
  }
  let saved = 0;
  if (entries.length) {
    const out = await saveResults(exam, entries);
    if (!out.ok) return { saved: 0, errors: [...errors, { line: 0, error: out.error }] };
    saved = out.saved;
  }
  return { saved, errors };
}

async function buildSheetStudents(exam: LoadedExam) {
  const s = await buildSheet(exam);
  return s.rows.map((r) => ({ id: r.studentId, fullName: r.fullName, studentCode: r.studentCode }));
}

/** To'liq natijali o'quvchi va ota-onalariga natija xabari (bir marta; `force` bilan qayta) */
export async function notifyResults(exam: LoadedExam, opts: { studentIds?: string[]; force?: boolean }) {
  const sheet = await buildSheet(exam);
  const participants = sheet.stats.complete;
  const targets = sheet.rows.filter(
    (r) =>
      r.percent !== null &&
      (!opts.studentIds || opts.studentIds.includes(r.studentId)) &&
      (opts.force || !r.notifiedAt)
  );
  const skipped = sheet.rows.filter((r) => r.percent !== null).length - targets.length;
  // "Imtihon natijasi" qoidasi yoqilgan bo'lsa natija qoida bo'yicha ketadi. Qoida Telegramni qamrasa,
  // quyidagi eski Telegram xabari yuborilmaydi.
  const ruled = targets.length
    ? await onExamResults({
        centerId: exam.centerId,
        examId: exam.id,
        title: exam.title,
        force: opts.force,
        items: targets.map((r) => ({ studentId: r.studentId, value: `${r.percent}%` })),
      })
    : { telegram: false, sent: new Set<string>(), failed: new Set<string>() };
  const bot = !ruled.telegram && !!(await botForCenter(exam.centerId));
  let sent = 0;
  let noChannel = 0;
  let failed = 0;
  for (const r of targets) {
    let delivered = ruled.sent.has(r.studentId);
    let error = ruled.failed.has(r.studentId);
    const ids = bot ? await studentAndParentIds(r.studentId) : [];
    const reachable = bot ? await prisma.user.count({ where: { id: { in: ids }, telegramId: { not: null }, isActive: true } }) : 0;
    if (reachable > 0) {
      const text = resultMessage({
        studentName: r.fullName,
        examTitle: exam.title,
        examDate: exam.examDate,
        percent: r.percent as number,
        status: r.status,
        passingPercent: exam.passingPercent,
        rank: r.rank,
        participants,
      });
      if ((await notifyUsers(ids, escapeHtml(text))) > 0) delivered = true;
      else error = true;
    }
    if (delivered) {
      await prisma.scoredExamResult.update({
        where: { examId_studentId: { examId: exam.id, studentId: r.studentId } },
        data: { notifiedAt: new Date() },
      });
      sent++;
    } else if (error) failed++;
    else noChannel++;
  }
  return { sent, noChannel, failed, skipped, noBot: !ruled.telegram && !bot && sent === 0 };
}
