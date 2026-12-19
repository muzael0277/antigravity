import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import {
  CUSTOM_FIELD_TYPE_LABELS,
  MAX_CUSTOM_FIELDS,
  parseFieldDef,
  slugifyKey,
  uniqueKey,
} from '@/lib/custom-fields';
import { listFieldDefs } from '@/lib/student-service';
import { fail, readBody, requireAuth, serverError } from '@/lib/student-http';

/**
 * O'quvchining qo'shimcha maydonlari ta'riflari. Ro'yxat: `students view` (faqat faol maydonlar; `?all=1` —
 * faolsizlari bilan, `settings edit` huquqi bilan). Yangi maydon yaratish: `settings edit`.
 */
export async function GET(req: NextRequest) {
  try {
    const r = await requireAuth([
      ['students', 'view'],
      ['settings', 'edit'],
    ]);
    if ('res' in r) return r.res;
    const { centerId, access } = r.ctx;
    const canManage = access.can('settings', 'edit');
    const all = canManage && new URL(req.url).searchParams.get('all') === '1';
    const fields = (await listFieldDefs(centerId)).filter((f) => all || f.isActive);
    return NextResponse.json({ fields, canManage, max: MAX_CUSTOM_FIELDS, types: CUSTOM_FIELD_TYPE_LABELS });
  } catch (error) {
    return serverError('Custom fields list', error);
  }
}

/** Body: { label, type: TEXT|NUMBER|DATE|SELECT, options?, required?, sortOrder? }. Kalit nomdan o'zi hosil bo'ladi. */
export async function POST(req: NextRequest) {
  try {
    const r = await requireAuth([['settings', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user } = r.ctx;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const parsed = parseFieldDef(body, { partial: false });
    if (!parsed.ok) return fail(parsed.error, 400);
    const { label = '', type = 'TEXT', options = [], required = false } = parsed.data;

    const created = await prisma.$transaction(async (tx) => {
      // Markaz bo'yicha qulf: bir vaqtda ikkita maydon bir xil kalit olmasin va chegaradan oshmasin
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customfield:${centerId}`}, 0))`;
      const existing = await tx.customFieldDef.findMany({
        where: { centerId, entity: 'STUDENT' },
        select: { key: true, label: true, sortOrder: true },
      });
      if (existing.length >= MAX_CUSTOM_FIELDS) {
        return { ok: false, error: `Ko'pi bilan ${MAX_CUSTOM_FIELDS} ta qo'shimcha maydon yaratish mumkin` } as const;
      }
      const lower = label.toLocaleLowerCase('uz');
      if (existing.some((f) => f.label.toLocaleLowerCase('uz') === lower)) {
        return { ok: false, error: 'Bu nomli maydon allaqachon bor' } as const;
      }
      const key = uniqueKey(slugifyKey(label), new Set(existing.map((f) => f.key)));
      const sortOrder = parsed.data.sortOrder ?? existing.reduce((max, f) => Math.max(max, f.sortOrder), 0) + 1;
      const field = await tx.customFieldDef.create({
        data: { centerId, entity: 'STUDENT', key, label, type, options, required, sortOrder },
      });
      return { ok: true, field } as const;
    });
    if (!created.ok) return fail(created.error, 409);

    audit(user, {
      section: 'settings',
      action: 'CREATE',
      entityType: 'CustomField',
      entityId: created.field.id,
      summary: `Qo'shimcha maydon yaratildi: ${created.field.label}`,
      after: { label: created.field.label, type: created.field.type, required: created.field.required },
    });
    return NextResponse.json({ field: created.field }, { status: 201 });
  } catch (error) {
    return serverError('Custom field create', error);
  }
}
