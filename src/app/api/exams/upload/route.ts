import { NextRequest, NextResponse } from 'next/server';
import { hasPermission } from '@/lib/permissions';
import { mediaKindOf } from '@/lib/exam-service';
import { currentExamUser, serverError, unauthorized } from '@/lib/exam-http';
import { isTooLarge, saveCenterUpload } from '@/lib/uploads';

/** Savol rasmi yoki Listening audiosini yuklash (5 MB gacha). Javob: { path, name, mime } */
export async function POST(req: NextRequest) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    if (!hasPermission(user.role, 'assignments:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const form = await req.formData();
    const file = form.get('file');
    const want = String(form.get('kind') || '');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'Fayl tanlang' }, { status: 400 });
    }
    const kind = mediaKindOf(file.type);
    if (!kind || (want && want !== kind)) {
      return NextResponse.json(
        { error: want === 'audio' ? 'Faqat audio fayl (mp3, m4a, ogg, wav)' : 'Faqat rasm (png, jpg, gif, webp)' },
        { status: 400 },
      );
    }
    try {
      const saved = await saveCenterUpload(user.centerId, file);
      return NextResponse.json({ path: saved.filePath, name: saved.fileName, mime: saved.mimeType, kind }, { status: 201 });
    } catch (err) {
      if (isTooLarge(err)) {
        return NextResponse.json({ error: 'Fayl hajmi 5 MB dan oshmasligi kerak' }, { status: 400 });
      }
      throw err;
    }
  } catch (err) {
    return serverError('Exam upload', err);
  }
}
