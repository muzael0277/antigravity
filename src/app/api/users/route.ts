import { after, NextRequest, NextResponse } from 'next/server';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { MIN_PASSWORD_LEN, PASSWORD_TOO_SHORT } from '@/lib/password-policy';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { getAccess, rolesUserCanManage } from '@/lib/permissions';
import { canHaveCustomRole, userSection } from '@/lib/access-core';
import { audit } from '@/lib/audit';
import { branchInCenter } from '@/lib/tenant';
import { normalizeOptionalUzPhone } from '@/lib/phone';
import { isValidBirthDate } from '@/lib/sms-core';
import { todayYmd } from '@/lib/billing-service';
import { limitBlock } from '@/lib/plan-service';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { generatePassword } from '@/lib/login-card';
import { onStudentRegistered } from '@/lib/messages';
import { validateCustomValues } from '@/lib/custom-fields';
import { listFieldDefs } from '@/lib/student-service';
import { parseGuardianInput, parseProfilePatch } from '@/lib/student-profile';

/** O'quvchi yaratishdagi ixtiyoriy profil maydonlari (eski forma yubormaydi) */
type StudentCreateExtras = {
  gender?: string | null;
  phone2?: string | null;
  address?: string | null;
  school?: string | null;
  gradeLevel?: string | null;
  shift?: string | null;
  registeredOn?: string | null;
  tags?: string[];
  studentStatus?: 'ACTIVE' | 'TRIAL';
  customFields?: Prisma.InputJsonObject;
};

type GuardianRow = {
  centerId: string;
  fullName: string;
  relation: string;
  phone: string | null;
  phone2: string | null;
  workplace: string | null;
  notes: string | null;
  isPrimary: boolean;
};

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser || !currentUser.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const access = await getAccess(currentUser);
  const seeStudents = access.can('students', 'view');
  const seeStaff = access.can('staff', 'view');
  if (!seeStudents && !seeStaff) {
    return NextResponse.json(
      { error: "Sizda foydalanuvchilarni ko'rish huquqi yo'q" },
      { status: 403 }
    );
  }
  const STUDENT_ROLES: Role[] = ['STUDENT', 'PARENT'];
  // ID'si yo'q o'quvchilarga (eski yozuvlar, rol o'zgargan) ID beriladi
  if (seeStudents) await ensureStudentCodesSafe(currentUser.centerId);

  // Multi-tenant: faqat joriy markaz (centerId) foydalanuvchilari olinadi.
  // Rollar matritsasi: faqat ko'rish huquqi bor turdagi foydalanuvchilar.
  const [users, branches] = await Promise.all([
    prisma.user.findMany({
      where: {
        centerId: currentUser.centerId,
        ...(seeStudents && seeStaff
          ? {}
          : { role: seeStudents ? { in: STUDENT_ROLES } : { notIn: STUDENT_ROLES } }),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        birthDate: true,
        studentCode: true,
        customRoleId: true,
        customRole: { select: { id: true, name: true, archivedAt: true } },
        branch: {
          select: { id: true, name: true },
        },
      },
    }),
    prisma.branch.findMany({
      where: { centerId: currentUser.centerId },
      orderBy: { isMain: 'desc' },
      select: { id: true, name: true, isMain: true },
    }),
  ]);

  return NextResponse.json({ users, branches });
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    const allowedRoles = await rolesUserCanManage(currentUser, 'create');
    if (allowedRoles.length === 0) {
      return NextResponse.json(
        { error: "Sizda yangi foydalanuvchi qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const phoneCheck = normalizeOptionalUzPhone(body.phone);
    if (!phoneCheck.ok) return NextResponse.json({ error: phoneCheck.error }, { status: 400 });
    const rawPhone = phoneCheck.value;
    const rawEmail = body.email ? String(body.email).trim().toLowerCase() : null;
    const role = body.role as Role;
    // O'quvchi uchun parolni tizim o'zi yaratishi mumkin (kirish kartasi): u faqat shu javobda qaytadi
    const generated = role === 'STUDENT' && body.generatePassword === true;
    const password = generated ? generatePassword() : String(body.password || '');
    const branchId = body.branchId ? String(body.branchId) : currentUser.branchId;

    if (!fullName || fullName.length < 2) {
      return NextResponse.json(
        { error: 'Ism va familiyani kiriting' },
        { status: 400 }
      );
    }

    if (!rawPhone && !rawEmail) {
      return NextResponse.json(
        { error: 'Telefon raqam yoki email kiritish majburiy' },
        { status: 400 }
      );
    }

    if (password.length < MIN_PASSWORD_LEN) {
      return NextResponse.json(
        { error: PASSWORD_TOO_SHORT },
        { status: 400 }
      );
    }

    if (!allowedRoles.includes(role)) {
      return NextResponse.json(
        { error: `Sizda "${role}" rolini yaratish huquqi yo'q` },
        { status: 403 }
      );
    }

    if (branchId && !(await branchInCenter(branchId, currentUser.centerId))) {
      return NextResponse.json(
        { error: 'Tanlangan filial topilmadi' },
        { status: 400 }
      );
    }

    // Tug'ilgan sana (ixtiyoriy, barcha rollar uchun)
    let birthDate: string | null = null;
    if (body.birthDate !== undefined && body.birthDate !== null && body.birthDate !== '') {
      if (!isValidBirthDate(body.birthDate, todayYmd())) {
        return NextResponse.json({ error: "Tug'ilgan sanani to'g'ri kiriting" }, { status: 400 });
      }
      birthDate = body.birthDate;
    }

    // O'quvchi profili (ixtiyoriy maydonlar): eski forma ularni yubormaydi va avvalgidek ishlaydi
    const studentData: StudentCreateExtras = {};
    const guardianRows: GuardianRow[] = [];
    if (role === 'STUDENT') {
      const profile = parseProfilePatch(body, todayYmd());
      if (!profile.ok) return NextResponse.json({ error: profile.error }, { status: 400 });
      Object.assign(studentData, profile.data);
      if (body.studentStatus !== undefined) {
        if (body.studentStatus !== 'ACTIVE' && body.studentStatus !== 'TRIAL') {
          return NextResponse.json({ error: "Yangi o'quvchi holati: o'qiyapti yoki sinov" }, { status: 400 });
        }
        studentData.studentStatus = body.studentStatus;
      }
      // Qo'shimcha maydonlar yuborilgan bo'lsa tekshiriladi (majburiylari ham)
      if (body.customFields !== undefined) {
        const v = validateCustomValues(await listFieldDefs(currentUser.centerId), body.customFields, {}, 'create');
        if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
        studentData.customFields = v.data as Prisma.InputJsonObject;
      }
      const rawGuardians: unknown[] = Array.isArray(body.guardians) ? body.guardians : body.guardian ? [body.guardian] : [];
      if (rawGuardians.length > 5) {
        return NextResponse.json({ error: "Yaratishda ko'pi bilan 5 ta ota-ona kontakti qo'shiladi" }, { status: 400 });
      }
      for (const raw of rawGuardians) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          return NextResponse.json({ error: "Ota-ona ma'lumoti noto'g'ri" }, { status: 400 });
        }
        const g = parseGuardianInput(raw as Record<string, unknown>, { partial: false });
        if (!g.ok) return NextResponse.json({ error: g.error }, { status: 400 });
        guardianRows.push({
          centerId: currentUser.centerId,
          fullName: g.data.fullName ?? '',
          relation: g.data.relation ?? 'OTHER',
          phone: g.data.phone ?? null,
          phone2: g.data.phone2 ?? null,
          workplace: g.data.workplace ?? null,
          notes: g.data.notes ?? null,
          isPrimary: false,
        });
      }
      // Bitta asosiy kontakt: aniq belgilangani, bo'lmasa birinchisi
      if (guardianRows.length > 0) {
        const marked = (rawGuardians as Array<Record<string, unknown>>).findIndex((g) => g.isPrimary === true);
        guardianRows[marked >= 0 ? marked : 0].isPrimary = true;
      }
    }

    if (role !== 'PARENT') {
      const blocked = await limitBlock(currentUser.centerId, role === 'STUDENT' ? 'students' : 'staff');
      if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
    }

    if (rawPhone) {
      const exists = await prisma.user.findUnique({ where: { phone: rawPhone } });
      if (exists) {
        return NextResponse.json(
          { error: 'Bu telefon raqam tizimda mavjud' },
          { status: 409 }
        );
      }
    }

    if (rawEmail) {
      const exists = await prisma.user.findUnique({ where: { email: rawEmail } });
      if (exists) {
        return NextResponse.json(
          { error: 'Bu email tizimda mavjud' },
          { status: 409 }
        );
      }
    }

    const passwordHash = await hashPassword(password);

    const newUser = await prisma.user.create({
      data: {
        centerId: currentUser.centerId,
        branchId: branchId || null,
        fullName,
        phone: rawPhone || null,
        email: rawEmail || null,
        passwordHash,
        role,
        birthDate,
        ...studentData,
        ...(guardianRows.length > 0 ? { guardians: { create: guardianRows } } : {}),
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    let studentCode: string | null = null;
    if (newUser.role === 'STUDENT') {
      await ensureStudentCodesSafe(currentUser.centerId, [newUser.id]);
      studentCode =
        (await prisma.user.findUnique({ where: { id: newUser.id }, select: { studentCode: true } }))
          ?.studentCode ?? null;
    }

    if (newUser.role === 'STUDENT') {
      const cid = currentUser.centerId;
      after(() => onStudentRegistered(cid, newUser.id));
    }

    audit(currentUser, {
      section: userSection(newUser.role),
      action: 'CREATE',
      entityType: 'User',
      entityId: newUser.id,
      summary: `Foydalanuvchi qo'shildi: ${newUser.fullName} (${newUser.role})`,
      after: {
        fullName: newUser.fullName,
        phone: newUser.phone,
        email: newUser.email,
        role: newUser.role,
        branchId: branchId || null,
        ...(newUser.role === 'STUDENT'
          ? { studentStatus: studentData.studentStatus ?? 'ACTIVE', guardianCount: guardianRows.length }
          : {}),
      },
    });
    return NextResponse.json(
      { user: { ...newUser, studentCode }, ...(generated ? { initialPassword: password } : {}) },
      { status: 201, ...(generated ? { headers: { 'Cache-Control': 'no-store' } } : {}) }
    );
  } catch (error) {
    console.error('Create user error:', error);
    return NextResponse.json(
      { error: "Foydalanuvchi qo'shishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

/**
 * Foydalanuvchini tahrirlash, faolsizlantirish yoki parolini tiklash.
 * Faqat o'zi yarata oladigan rollardagi foydalanuvchilarni o'zgartira oladi.
 */
export async function PATCH(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    const access = await getAccess(currentUser);
    if (!access.can('students', 'edit') && !access.can('staff', 'edit')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const target = await prisma.user.findFirst({
      where: { id, centerId: currentUser.centerId },
      select: {
        id: true,
        role: true,
        phone: true,
        email: true,
        sessionVersion: true,
        fullName: true,
        branchId: true,
        isActive: true,
        birthDate: true,
        customRoleId: true,
      },
    });
    if (!target) {
      return NextResponse.json({ error: 'Foydalanuvchi topilmadi' }, { status: 404 });
    }

    const allowedRoles = await rolesUserCanManage(currentUser, 'edit');
    const isSelf = target.id === currentUser.id;
    if (!isSelf && !allowedRoles.includes(target.role)) {
      return NextResponse.json(
        { error: "Bu foydalanuvchini o'zgartirish huquqingiz yo'q" },
        { status: 403 }
      );
    }

    const data: {
      fullName?: string;
      phone?: string | null;
      email?: string | null;
      role?: Role;
      branchId?: string | null;
      isActive?: boolean;
      passwordHash?: string;
      sessionVersion?: number;
      birthDate?: string | null;
      customRoleId?: string | null;
    } = {};

    // Tug'ilgan sana (ixtiyoriy, YYYY-MM-DD): tug'ilgan kun tabrigi uchun
    if (body.birthDate !== undefined) {
      if (body.birthDate === null || body.birthDate === '') data.birthDate = null;
      else if (isValidBirthDate(body.birthDate, todayYmd())) data.birthDate = body.birthDate;
      else return NextResponse.json({ error: "Tug'ilgan sanani to'g'ri kiriting" }, { status: 400 });
    }

    if (body.fullName !== undefined) {
      const fullName = String(body.fullName).trim();
      if (fullName.length < 2) {
        return NextResponse.json({ error: 'Ism va familiyani kiriting' }, { status: 400 });
      }
      data.fullName = fullName.slice(0, 120);
    }

    let phoneValue: string | null = null;
    if (body.phone !== undefined) {
      const pc = normalizeOptionalUzPhone(body.phone);
      if (!pc.ok) return NextResponse.json({ error: pc.error }, { status: 400 });
      phoneValue = pc.value;
    }

    if (body.phone !== undefined || body.email !== undefined) {
      // Yuborilmagan maydon o'zgarmaydi
      const phone = body.phone === undefined ? target.phone : phoneValue;
      const email =
        body.email === undefined
          ? target.email
          : body.email
            ? String(body.email).trim().toLowerCase()
            : null;
      if (!phone && !email) {
        return NextResponse.json(
          { error: 'Telefon raqam yoki email kiritish majburiy' },
          { status: 400 }
        );
      }
      const clash = await prisma.user.findFirst({
        where: {
          id: { not: target.id },
          OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])],
        },
        select: { id: true },
      });
      if (clash) {
        return NextResponse.json(
          { error: 'Bu telefon yoki email boshqa foydalanuvchida mavjud' },
          { status: 409 }
        );
      }
      data.phone = phone;
      data.email = email;
    }

    if (body.role !== undefined && body.role !== target.role) {
      if (isSelf) {
        return NextResponse.json(
          { error: "O'z rolingizni o'zgartira olmaysiz" },
          { status: 400 }
        );
      }
      if (!allowedRoles.includes(body.role as Role)) {
        return NextResponse.json({ error: "Bu rolni berish huquqingiz yo'q" }, { status: 403 });
      }
      data.role = body.role as Role;
    }

    if (body.branchId !== undefined) {
      const branchId = body.branchId ? String(body.branchId) : null;
      if (branchId && !(await branchInCenter(branchId, currentUser.centerId))) {
        return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
      }
      data.branchId = branchId;
    }

    if (body.isActive !== undefined) {
      if (isSelf && !body.isActive) {
        return NextResponse.json(
          { error: "O'zingizni faolsizlantira olmaysiz" },
          { status: 400 }
        );
      }
      // Faolsizlantirish / qayta faollashtirish = "Arxivlash" huquqi
      if (
        Boolean(body.isActive) !== target.isActive &&
        !isSelf &&
        !(await rolesUserCanManage(currentUser, 'archive')).includes(target.role)
      ) {
        return NextResponse.json({ error: "Faolsizlantirish huquqingiz yo'q" }, { status: 403 });
      }
      data.isActive = Boolean(body.isActive);
    }

    // Maxsus rol (Rollar): faqat ADMIN biriktiradi, faqat xodimga (ADMIN emas)
    if (body.customRoleId !== undefined && (body.customRoleId || null) !== target.customRoleId) {
      if (currentUser.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Maxsus rolni faqat admin biriktiradi' }, { status: 403 });
      }
      const customRoleId = body.customRoleId ? String(body.customRoleId) : null;
      const finalRole = data.role ?? target.role;
      if (customRoleId) {
        if (!canHaveCustomRole(finalRole)) {
          return NextResponse.json(
            { error: "Maxsus rol faqat xodimga (admin, o'quvchi va ota-onadan tashqari) biriktiriladi" },
            { status: 400 }
          );
        }
        const cr = await prisma.customRole.findFirst({
          where: { id: customRoleId, centerId: currentUser.centerId, archivedAt: null },
          select: { id: true },
        });
        if (!cr) return NextResponse.json({ error: 'Maxsus rol topilmadi' }, { status: 400 });
      }
      data.customRoleId = customRoleId;
    }
    // Rol xodim bo'lmagan rolga o'zgarsa, maxsus rol olib tashlanadi
    if (data.role && !canHaveCustomRole(data.role) && (data.customRoleId ?? target.customRoleId)) {
      data.customRoleId = null;
    }

    if (body.password) {
      const password = String(body.password);
      if (password.length < MIN_PASSWORD_LEN) {
        return NextResponse.json(
          { error: PASSWORD_TOO_SHORT },
          { status: 400 }
        );
      }
      data.passwordHash = await hashPassword(password);
      data.sessionVersion = (target.sessionVersion ?? 0) + 1;
    }

    // Guruhi bor o'qituvchini boshqa rolga o'tkazib bo'lmaydi
    if (data.role && target.role === 'TEACHER') {
      const groups = await prisma.group.count({ where: { teacherId: target.id } });
      if (groups > 0) {
        return NextResponse.json(
          { error: "Bu o'qituvchining guruhlari bor. Avval guruhlarni boshqa o'qituvchiga o'tkazing." },
          { status: 400 }
        );
      }
    }

    // Qayta faollashtirish yoki rol turini almashtirish ham tarif chegarasiga kiradi
    const slot = (r: Role) => (r === 'STUDENT' ? 'students' : r === 'PARENT' ? null : 'staff');
    const nextSlot = slot(data.role ?? target.role);
    const nextActive = data.isActive ?? target.isActive;
    if (nextSlot && nextActive && (!target.isActive || slot(target.role) !== nextSlot)) {
      const blocked = await limitBlock(currentUser.centerId, nextSlot);
      if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
    }

    let updated = await prisma.user.update({
      where: { id: target.id },
      data,
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        birthDate: true,
        studentCode: true,
        customRoleId: true,
        customRole: { select: { id: true, name: true, archivedAt: true } },
        branch: { select: { id: true, name: true } },
      },
    });
    if (updated.role === 'STUDENT' && !updated.studentCode && currentUser.centerId) {
      await ensureStudentCodesSafe(currentUser.centerId, [updated.id]);
      const code = await prisma.user.findUnique({ where: { id: updated.id }, select: { studentCode: true } });
      updated = { ...updated, studentCode: code?.studentCode ?? null };
    }

    const archived = data.isActive !== undefined && data.isActive !== target.isActive;
    audit(currentUser, {
      section: userSection(target.role),
      action: archived ? (data.isActive ? 'RESTORE' : 'ARCHIVE') : 'UPDATE',
      entityType: 'User',
      entityId: target.id,
      summary: `${archived ? (data.isActive ? 'Faollashtirildi' : 'Faolsizlantirildi') : "Foydalanuvchi o'zgartirildi"}: ${updated.fullName}`,
      before: { ...target, ...(data.passwordHash ? { passwordHash: 'old' } : {}) },
      // Parol o'zgarsa faqat belgisi qoladi (qiymat yo'q, ikkala tomonda ham [yashirin])
      after: { ...data, ...(data.passwordHash ? { passwordHash: 'changed' } : {}) },
      ignore: ['id', 'sessionVersion'],
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    console.error('Update user error:', error);
    return NextResponse.json(
      { error: "Foydalanuvchini yangilashda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}
