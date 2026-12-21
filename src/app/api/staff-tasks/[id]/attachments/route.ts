import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { saveCenterUpload, UploadError } from '@/lib/uploads';
import { canWork } from '@/lib/staff-task-service';
import { requireTask } from '@/lib/staff-task-http';

const MAX_FILES = 20;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  if (!canWork(r.actor, r.task)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'Faylni tanlang' }, { status: 400 });
  if ((await prisma.staffTaskAttachment.count({ where: { taskId: r.task.id } })) >= MAX_FILES) {
    return NextResponse.json({ error: `Bir vazifaga ko'pi bilan ${MAX_FILES} ta fayl` }, { status: 400 });
  }
  try {
    const up = await saveCenterUpload(r.actor.centerId, file);
    const att = await prisma.staffTaskAttachment.create({
      data: { taskId: r.task.id, fileName: up.fileName, filePath: up.filePath, fileSize: up.fileSize, mimeType: up.mimeType, uploadedById: r.actor.id },
      select: { id: true },
    });
    return NextResponse.json({ id: att.id }, { status: 201 });
  } catch (e) {
    if (e instanceof UploadError && e.code === 'FILE_TOO_LARGE') return NextResponse.json({ error: 'Fayl hajmi 5 MB dan oshmasin' }, { status: 400 });
    throw e;
  }
}
