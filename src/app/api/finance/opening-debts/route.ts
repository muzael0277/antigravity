import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { buildOpeningDebtTemplate, parseExcelRows } from '@/lib/excel';
import { buildOpeningPreview, OPENING_TEMPLATE_HEADERS, parseCsvRows } from '@/lib/opening-debt';
import { canEnterOpeningDebts } from '@/lib/opening-debt-access';
import { createOpeningDebts, openingDebtAmounts, todayYmd } from '@/lib/billing-service';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

async function allowedUser() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) } as const;
  }
  if (!(await canEnterOpeningDebts(user))) {
    return {
      error: NextResponse.json({ error: 'Eski qarzlarni faqat markaz egasi (admin) kirita oladi' }, { status: 403 }),
    } as const;
  }
  return { user, centerId: user.centerId } as const;
}

/** Bo'sh Excel shablonni yuklab olish */
export async function GET() {
  const a = await allowedUser();
  if ('error' in a) return a.error;
  const buf = await buildOpeningDebtTemplate(OPENING_TEMPLATE_HEADERS);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="eski-qarzlar-shablon.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Excel (.xlsx) yoki CSV fayldan eski qarzlarni yuklash.
 * FormData: file, mode = preview | save, expected (save uchun: tekshiruvda chiqqan to'g'ri qatorlar soni).
 * preview hech narsa saqlamaydi. save faylni qayta tekshiradi va faqat xatosiz qatorlarni yozadi.
 */
export async function POST(req: NextRequest) {
  try {
    const a = await allowedUser();
    if ('error' in a) return a.error;
    const { user, centerId } = a;

    const form = await req.formData();
    const file = form.get('file');
    const mode = String(form.get('mode') || 'preview');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Excel faylni tanlang' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Fayl hajmi 5 MB dan oshmasligi kerak' }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
    const rows = isCsv ? parseCsvRows(buffer.toString('utf8')) : await parseExcelRows(buffer);
    if (rows.length === 0) {
      return NextResponse.json({ error: "Fayl bo'sh yoki o'qib bo'lmadi" }, { status: 400 });
    }

    await ensureStudentCodesSafe(centerId);
    const students = await prisma.user.findMany({
      where: { centerId, role: 'STUDENT' },
      select: { id: true, fullName: true, phone: true, studentCode: true },
    });
    const preview = buildOpeningPreview(rows, students, {
      today: todayYmd(),
      existing: await openingDebtAmounts(centerId),
    });

    if (mode !== 'save') return NextResponse.json(preview);

    const expected = Number(form.get('expected'));
    if (!Number.isFinite(expected) || expected !== preview.validCount) {
      return NextResponse.json(
        { error: "Ma'lumot tekshiruvdan keyin o'zgargan. Faylni qaytadan tekshiring." },
        { status: 409 }
      );
    }
    if (preview.validCount === 0) {
      return NextResponse.json({ error: "Saqlanadigan to'g'ri qator yo'q" }, { status: 400 });
    }
    const items = preview.rows
      .filter((r) => !r.error && r.studentId && r.amount && r.date)
      .map((r) => ({ studentId: r.studentId!, amount: r.amount!, date: r.date!, note: r.note }));
    const { created, skipped } = await createOpeningDebts({ centerId, items, source: 'IMPORT', actorId: user.id });
    const total = created.reduce((s, c) => s + c.amount, 0);
    audit(user, {
      section: 'finance',
      action: 'CREATE',
      entityType: 'Charge',
      entityId: created[0]?.id ?? null,
      summary: `Excel'dan eski qarzlar yuklandi: ${created.length} ta o'quvchi, jami ${total.toLocaleString('ru-RU')} so'm`,
      after: { count: created.length, total, skipped, file: file.name.slice(0, 120) },
    });
    return NextResponse.json({ created: created.length, total, skipped, errorCount: preview.errorCount });
  } catch (error) {
    console.error('Opening debts import error:', error);
    return NextResponse.json({ error: 'Faylni yuklashda xatolik' }, { status: 500 });
  }
}
