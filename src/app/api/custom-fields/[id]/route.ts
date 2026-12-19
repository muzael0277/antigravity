import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseFieldDef } from '@/lib/custom-fields';
import { fail, readBody, requireAuth, serverError } from '@/lib/student-http';

/**
 * Qo'shimcha maydonni o'zgartirish: nom, variantlar, majburiylik, tartib va faolligi. Huquq: `settings edit`.
 * Maydon turi va kaliti o'zgarmaydi; maydon O'CHIRILMAYDI, faqat `isActive: false` qilinadi: o'quvchilarda
 * saqlangan eski qiymatlar yo'qolmaydi.
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireAuth([['settings', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user } = r.ctx;
    const { id } = await context.params;

    const current = await prisma.customFieldDef.findFirst({ where: { id, centerId, entity: 'STUDENT' } });
    if (!current) return fail('Maydon topilmadi', 404);

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const parsed = parseFieldDef(body, { partial: true, existingType: current.type });
    if (!parsed.ok) return fail(parsed.error, 400);

    const data = {
      ...parsed.data,
      ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
    };
    if (Object.keys(data).length === 0) return fail("O'zgartirish uchun maydon yuborilmadi", 400);

    if (data.label) {
      const clash = await prisma.customFieldDef.findFirst({
        where: { centerId, entity: 'STUDENT', id: { not: id }, label: { equals: data.label, mode: 'insensitive' } },
        select: { id: true },
      });
      if (clash) return fail('Bu nomli maydon allaqachon bor', 409);
    }

    const updated = await prisma.customFieldDef.update({ where: { id }, data });
    const view = (f: typeof current) => ({
      label: f.label,
      options: f.options.join(', '),
      required: f.required,
      isActive: f.isActive,
      sortOrder: f.sortOrder,
    });
    audit(user, {
      section: 'settings',
      action: 'UPDATE',
      entityType: 'CustomField',
      entityId: id,
      summary: `Qo'shimcha maydon o'zgartirildi: ${updated.label}`,
      before: view(current),
      after: view(updated),
    });
    return NextResponse.json({ field: updated });
  } catch (error) {
    return serverError('Custom field update', error);
  }
}
