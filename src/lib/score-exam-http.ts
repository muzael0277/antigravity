import { NextResponse } from 'next/server';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { loadExam, type Actor, type LoadedExam } from './score-exam-service';

type Action = 'view' | 'create' | 'edit' | 'archive';
export interface ExamAuth {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  actor: Actor;
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Kirgan va `tests` bo'limida kerakli huquqi bor foydalanuvchi. O'quvchi/ota-ona rollari kira olmaydi. */
export async function requireExamAuth(action: Action): Promise<{ auth: ExamAuth } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  if (user.role === 'STUDENT' || user.role === 'PARENT') return { res: fail("Huquq yo'q", 403) };
  if (!(await can(user, 'tests', action))) return { res: fail("Huquq yo'q", 403) };
  return { auth: { user, actor: { id: user.id, role: user.role, centerId: user.centerId } } };
}

/** Imtihonni (markaz va o'qituvchi doirasida) yuklaydi */
export async function requireExam(
  id: string,
  action: Action
): Promise<{ auth: ExamAuth; exam: LoadedExam } | { res: NextResponse }> {
  const a = await requireExamAuth(action);
  if ('res' in a) return a;
  const exam = await loadExam(a.auth.actor, id);
  if (!exam) return { res: fail('Imtihon topilmadi', 404) };
  return { auth: a.auth, exam };
}
