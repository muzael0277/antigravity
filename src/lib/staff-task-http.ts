import { NextResponse } from 'next/server';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { loadTask, type LoadedTask, type TaskActor } from './staff-task-service';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Vazifalar faqat xodimlar uchun (o'quvchi/ota-ona yo'q). `manage` = kpi:manage — hammasini ko'rish va boshqalarga tayinlash. */
export async function requireTaskActor(): Promise<{ actor: TaskActor; user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  if (user.role === 'STUDENT' || user.role === 'PARENT') return { res: fail("Huquq yo'q", 403) };
  const manage = await can(user, 'kpi', 'create');
  return { user, actor: { id: user.id, role: user.role, centerId: user.centerId, manage } };
}

export async function requireTask(id: string): Promise<{ actor: TaskActor; user: Awaited<ReturnType<typeof getCurrentUser>> & object; task: LoadedTask } | { res: NextResponse }> {
  const a = await requireTaskActor();
  if ('res' in a) return a;
  const task = await loadTask(a.actor, id);
  if (!task) return { res: fail('Vazifa topilmadi', 404) };
  return { ...a, task };
}
