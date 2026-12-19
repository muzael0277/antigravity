import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteCenterUpload, saveCenterUpload } from '@/lib/uploads';
import { buildContractVars, createContractDocument } from '@/lib/student-service';
import {
  CONTRACT_NUMBER_TOKEN,
  CONTRACT_PLACEHOLDERS,
  DEFAULT_CONTRACT_TEMPLATE,
  DEFAULT_CONTRACT_TITLE,
  renderTemplate,
  unknownPlaceholders,
} from '@/lib/contract-template';
import {
  DOCUMENT_KIND_LABELS,
  MAX_CONTRACT_CHARS,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS_PER_STUDENT,
  MIN_CONTRACT_CHARS,
  documentExtensionMatches,
  isUploadKind,
  parseDocumentTitle,
  safeFileName,
  sniffDocumentMime,
} from '@/lib/student-documents';
import { auditStudentEvent, fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

type Params = { params: Promise<{ id: string }> };

/**
 * Hujjatlar ro'yxati (`students view`) yoki shartnoma qoralamasi (`?draft=contract`, `students edit`).
 * Qoralama: markaz, o'quvchi, ota-ona va guruhlar ma'lumotlari bilan to'ldirilgan matn; shartnoma raqami
 * `{{contractNumber}}` belgisida qoladi va faqat saqlash paytida beriladi.
 */
export async function GET(req: NextRequest, context: Params) {
  try {
    const draft = new URL(req.url).searchParams.get('draft');
    if (draft !== null && draft !== 'contract') return fail("Noma'lum hujjat turi", 400);

    const r = await requireStudent(context.params, [['students', draft ? 'edit' : 'view']]);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;

    if (draft === 'contract') {
      const vars = await buildContractVars(centerId, student.id, user.center?.name ?? '');
      if (!vars) return fail("O'quvchi topilmadi", 404);
      const { text, missing } = renderTemplate(DEFAULT_CONTRACT_TEMPLATE, {
        ...vars,
        contractNumber: CONTRACT_NUMBER_TOKEN,
      });
      return NextResponse.json({
        title: DEFAULT_CONTRACT_TITLE,
        text,
        missing,
        placeholders: CONTRACT_PLACEHOLDERS,
        numberToken: CONTRACT_NUMBER_TOKEN,
      });
    }

    const rows = await prisma.studentDocument.findMany({
      where: { centerId, studentId: student.id },
      orderBy: { createdAt: 'desc' },
      take: MAX_DOCUMENTS_PER_STUDENT + 20,
      select: {
        id: true,
        kind: true,
        title: true,
        number: true,
        filePath: true,
        fileName: true,
        fileSize: true,
        mimeType: true,
        createdByName: true,
        createdAt: true,
      },
    });
    return NextResponse.json({
      // Ichki fayl yo'li tashqariga chiqarilmaydi: yuklab olish `documents/[did]` orqali
      documents: rows.map(({ filePath, ...d }) => ({ ...d, hasFile: !!filePath })),
      kinds: DOCUMENT_KIND_LABELS,
      canEdit: access.can('students', 'edit'),
    });
  } catch (error) {
    return serverError('Student documents list', error);
  }
}

/**
 * Hujjat qo'shish. Ikki xil:
 *  - JSON { title?, content }: shartnoma matni saqlanadi, raqam (SH-2026-0001) markaz bo'yicha ketma-ket beriladi;
 *  - multipart { file, kind: PASSPORT|CERTIFICATE|OTHER, title? }: PDF, rasm (JPG/PNG/WEBP) yoki Word fayl, 5 MB gacha.
 * Huquq: `students edit`.
 */
export async function POST(req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const existing = await prisma.studentDocument.count({ where: { centerId, studentId: student.id } });
    if (existing >= MAX_DOCUMENTS_PER_STUDENT) {
      return fail(`Bitta o'quvchiga ko'pi bilan ${MAX_DOCUMENTS_PER_STUDENT} ta hujjat biriktirish mumkin`, 409);
    }

    const isForm = (req.headers.get('content-type') ?? '').toLowerCase().includes('multipart/form-data');

    // --- Shartnoma ---
    if (!isForm) {
      const body = await readBody(req);
      if (!body) return fail("So'rov noto'g'ri", 400);
      const title = parseDocumentTitle(body.title, DEFAULT_CONTRACT_TITLE);
      if (!title.ok) return fail(title.error, 400);
      const raw = typeof body.content === 'string' ? body.content.replace(/\r\n/g, '\n').trim() : '';
      if (raw.length < MIN_CONTRACT_CHARS) return fail('Shartnoma matni juda qisqa', 400);
      if (raw.length > MAX_CONTRACT_CHARS) return fail(`Shartnoma matni ${MAX_CONTRACT_CHARS} belgidan oshmasin`, 400);
      const unknown = unknownPlaceholders(raw);
      if (unknown.length > 0) {
        return fail(`Matnda noma'lum o'rinbosar bor: ${unknown.map((k) => `{{${k}}}`).join(', ')}`, 400);
      }

      // Matnda qolib ketgan ma'lum o'rinbosarlar saqlashdan oldin to'ldiriladi (raqam bundan mustasno)
      const vars = await buildContractVars(centerId, student.id, user.center?.name ?? '');
      if (!vars) return fail("O'quvchi topilmadi", 404);
      const { text } = renderTemplate(raw, { ...vars, contractNumber: CONTRACT_NUMBER_TOKEN });

      const doc = await createContractDocument({
        centerId,
        studentId: student.id,
        title: title.data,
        content: text,
        actor: { id: user.id, fullName: user.fullName },
      });
      auditStudentEvent(user, student.id, `Shartnoma yaratildi: ${doc.number} — ${student.fullName}`, {
        documentKind: 'CONTRACT',
        documentNumber: doc.number,
      });
      return NextResponse.json(
        { document: { id: doc.id, kind: doc.kind, title: doc.title, number: doc.number, createdAt: doc.createdAt } },
        { status: 201 }
      );
    }

    // --- Fayl ---
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    const kind = form?.get('kind');
    if (!(file instanceof File)) return fail('Faylni tanlang', 400);
    if (!isUploadKind(kind)) return fail('Hujjat turini tanlang', 400);
    if (file.size === 0) return fail("Fayl bo'sh", 400);
    if (file.size > MAX_DOCUMENT_BYTES) return fail('Fayl hajmi 5 MB dan oshmasin', 413);

    const mime = sniffDocumentMime(new Uint8Array(await file.arrayBuffer()));
    if (!mime || !documentExtensionMatches(file.name, mime)) {
      return fail('Faqat PDF, rasm (JPG, PNG, WEBP) yoki Word (DOC, DOCX) fayllari qabul qilinadi', 400);
    }
    const fileName = safeFileName(file.name);
    const title = parseDocumentTitle(form?.get('title') ?? undefined, fileName.replace(/\.[^.]+$/, '') || fileName);
    if (!title.ok) return fail(title.error, 400);

    const saved = await saveCenterUpload(centerId, file);
    let doc;
    try {
      doc = await prisma.studentDocument.create({
        data: {
          centerId,
          studentId: student.id,
          kind,
          title: title.data,
          filePath: saved.filePath,
          fileName,
          fileSize: saved.fileSize,
          mimeType: mime,
          createdById: user.id,
          createdByName: user.fullName,
        },
        select: { id: true, kind: true, title: true, fileName: true, fileSize: true, createdAt: true },
      });
    } catch (error) {
      await deleteCenterUpload(centerId, saved.filePath);
      throw error;
    }
    auditStudentEvent(user, student.id, `Hujjat yuklandi: ${doc.title} — ${student.fullName}`, {
      documentKind: kind,
      documentCount: existing + 1,
    });
    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    return serverError('Student document create', error);
  }
}
