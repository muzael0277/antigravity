import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteCenterUpload, readCenterUpload } from '@/lib/uploads';
import { canEditFields } from '@/lib/staff-task-service';
import { requireTask } from '@/lib/staff-task-http';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const { id, aid } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  const att = await prisma.staffTaskAttachment.findFirst({ where: { id: aid, taskId: r.task.id } });
  if (!att) return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
  const buf = await readCenterUpload(r.actor.centerId, att.filePath).catch(() => null);
  if (!buf) return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(att.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const { id, aid } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  const att = await prisma.staffTaskAttachment.findFirst({ where: { id: aid, taskId: r.task.id } });
  if (!att) return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
  if (!(canEditFields(r.actor, r.task) || att.uploadedById === r.actor.id)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  await prisma.staffTaskAttachment.delete({ where: { id: att.id } });
  await deleteCenterUpload(r.actor.centerId, att.filePath);
  return NextResponse.json({ ok: true });
}
