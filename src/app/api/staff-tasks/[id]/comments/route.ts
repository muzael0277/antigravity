import { NextRequest, NextResponse } from 'next/server';
import { addComment, canWork } from '@/lib/staff-task-service';
import { requireTask } from '@/lib/staff-task-http';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  if (!canWork(r.actor, r.task)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { body?: unknown } | null;
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  if (!text) return NextResponse.json({ error: 'Izoh matnini kiriting' }, { status: 400 });
  const cid = await addComment(r.actor, r.task, text);
  return NextResponse.json({ id: cid }, { status: 201 });
}
