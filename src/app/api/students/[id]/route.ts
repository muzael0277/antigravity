import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { rolesUserCanManage } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { todayYmd } from '@/lib/billing-service';
import { parseProfilePatch, type ProfilePatch } from '@/lib/student-profile';
import { sanitizeStored, validateCustomValues } from '@/lib/custom-fields';
import { visibleTabs } from '@/lib/student-tabs';
import { listFieldDefs, loadStudentProfile } from '@/lib/student-service';
import { VIEW_PROFILE, fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

/** O'quvchi profili (umumiy ma'lumot, guruhlar, ota-ona kontaktlari) va joriy foydalanuvchi huquqlari */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, VIEW_PROFILE);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;

    const [profile, editRoles, archiveRoles, createRoles] = await Promise.all([
      loadStudentProfile(centerId, student.id, access.can('finance', 'view')),
      rolesUserCanManage(user, 'edit'),
      rolesUserCanManage(user, 'archive'),
      rolesUserCanManage(user, 'create'),
    ]);
    if (!profile) return fail("O'quvchi topilmadi", 404);

    // Interfeys tugmalari va tablar shu yerdan: server har bir amalda huquqni qayta tekshiradi
    const perms = {
      edit: editRoles.includes('STUDENT'),
      archive: archiveRoles.includes('STUDENT'),
      create: createRoles.includes('STUDENT'),
      finance: access.can('finance', 'view'),
      financeCreate: access.can('finance', 'create'),
      financeEdit: access.can('finance', 'edit'),
      financeArchive: access.can('finance', 'archive'),
      attendance: access.can('attendance', 'view'),
      tests: access.can('tests', 'view'),
      messages: access.can('messages', 'view'),
      audit: access.can('audit', 'view'),
      groupsEdit: access.can('groups', 'edit'),
      settings: access.can('settings', 'edit'),
    };
    // Qaysi tablar ko'rinishi serverda hal qilinadi (`TAB_NEEDS`): interfeys faqat shu ro'yxatni chizadi
    const tabs = visibleTabs((section, action) => access.can(section, action));
    return NextResponse.json({ ...profile, perms, tabs });
  } catch (error) {
    return serverError('Student profile', error);
  }
}

/**
 * Profil maydonlarini tahrirlash: jins, qo'shimcha telefon, manzil, maktab, sinf, smena, ro'yxatdan
 * o'tgan sana, teglar va qo'shimcha maydonlar. Ism, telefon, email, tug'ilgan sana, filial va
 * hisob faolligi mavjud `/api/users` orqali o'zgaradi (bitta joyda, takrorlanmaydi).
 * Faqat yuborilgan maydonlar o'zgaradi.
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);

    const parsed = parseProfilePatch(body, todayYmd());
    if (!parsed.ok) return fail(parsed.error, 400);
    const patch: ProfilePatch = parsed.data;

    const current = await prisma.user.findFirst({
      where: { id: student.id, centerId },
      select: {
        gender: true,
        phone2: true,
        address: true,
        school: true,
        gradeLevel: true,
        shift: true,
        registeredOn: true,
        tags: true,
        customFields: true,
      },
    });
    if (!current) return fail("O'quvchi topilmadi", 404);

    const data: Prisma.UserUpdateInput = { ...patch };
    let customAfter: Record<string, unknown> | undefined;
    if (body.customFields !== undefined) {
      const defs = await listFieldDefs(centerId);
      const v = validateCustomValues(defs, body.customFields, current.customFields, 'update');
      if (!v.ok) return fail(v.error, 400);
      data.customFields = v.data as Prisma.InputJsonObject;
      customAfter = v.data;
    }
    if (Object.keys(data).length === 0) return fail("O'zgartirish uchun maydon yuborilmadi", 400);

    await prisma.user.update({ where: { id: student.id }, data });

    audit(user, {
      section: 'students',
      action: 'UPDATE',
      entityType: 'Student',
      entityId: student.id,
      summary: `O'quvchi profili o'zgartirildi: ${student.fullName}`,
      before: { ...pickFields(current, patch), ...(customAfter ? { customFields: sanitizeStored(current.customFields) } : {}) },
      after: { ...patch, ...(customAfter ? { customFields: customAfter } : {}) },
    });

    const profile = await loadStudentProfile(centerId, student.id, access.can('finance', 'view'));
    return NextResponse.json(profile);
  } catch (error) {
    return serverError('Student update', error);
  }
}

/** Faqat o'zgartirilayotgan maydonlarning joriy qiymatlari (audit uchun) */
function pickFields(current: Record<string, unknown>, patch: ProfilePatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) out[k] = current[k] ?? null;
  return out;
}
