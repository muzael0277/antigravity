import { NextRequest, NextResponse } from 'next/server';
import type { LeadSource, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { can, rolesUserCanManage } from '@/lib/permissions';
import { joinName, parseExcelRows, pickCol } from '@/lib/excel';
import { normalizeOptionalUzPhone } from '@/lib/phone';
import { countUsage, getCenterPlan } from '@/lib/plan-service';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { limitErrorMessage } from '@/lib/plans';
import { generatePassword } from '@/lib/login-card';
import { MIN_PASSWORD_LEN, PASSWORD_TOO_SHORT } from '@/lib/password-policy';
import { enrollGuard } from '@/lib/group-schedule-service';
import { enrollStudent, todayYmd } from '@/lib/billing-service';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    const centerId = user.centerId;

    const formData = await req.formData();
    const target = String(formData.get('target') || '');
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Excel faylni tanlang' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: 'Fayl hajmi 5 MB dan oshmasligi kerak' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const rows = await parseExcelRows(buffer);
    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Excel fayl bo'sh yoki o'qib bo'lmadi" },
        { status: 400 }
      );
    }

    // 1. Lidlar importi
    if (target === 'leads') {
      if (!(await can(user, 'reports', 'create')) || !(await can(user, 'leads', 'create'))) {
        return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
      }
      let imported = 0;
      let skipped = 0;
      const errors: string[] = [];
      // Mavjud lidlar telefoni (oxirgi 9 raqam) — takroriy lidlar qo'shilmasin
      const phoneTail = (p: string) => p.replace(/\D/g, '').slice(-9);
      const knownPhones = new Set(
        (
          await prisma.lead.findMany({ where: { centerId }, select: { phone: true } })
        ).map((l) => phoneTail(l.phone))
      );

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const fullName = joinName(
          pickCol(row, ['ism', 'first_name', 'firstname']),
          pickCol(row, ['familiya', 'last_name', 'lastname']),
          pickCol(row, ['ism-familiya', 'fullname', 'fio'])
        );
        const phoneRes = normalizeOptionalUzPhone(pickCol(row, ['telefon', 'phone', 'tel']));
        if (!phoneRes.ok) {
          skipped++;
          errors.push(`${i + 2}-qator: ${phoneRes.error}`);
          continue;
        }
        const phone = phoneRes.value;
        if (!fullName || !phone) {
          skipped++;
          errors.push(`${i + 2}-qator: Ism/Familiya yoki telefon yetishmayapti`);
          continue;
        }
        if (knownPhones.has(phoneTail(phone))) {
          skipped++;
          errors.push(`${i + 2}-qator: ${phone} raqamli lid allaqachon mavjud`);
          continue;
        }
        knownPhones.add(phoneTail(phone));
        const rawSrc = pickCol(row, ['manba', 'source']).toUpperCase();
        const source: LeadSource = [
          'INSTAGRAM',
          'TELEGRAM',
          'PHONE',
          'REFERRAL',
          'OTHER',
        ].includes(rawSrc)
          ? (rawSrc as LeadSource)
          : 'INSTAGRAM';

        await prisma.lead.create({
          data: {
            centerId,
            branchId: user.branchId,
            fullName,
            phone,
            courseName: pickCol(row, ['kurs', 'course']) || null,
            source,
            status: 'NEW',
            notes: pickCol(row, ['izoh', 'notes']) || null,
          },
        });
        imported++;
      }

      return NextResponse.json({ imported, skipped, errors: errors.slice(0, 10) });
    }

    // 2. Foydalanuvchilar importi (students / teachers / parents)
    const roleMap: Record<string, Role> = {
      students: 'STUDENT',
      teachers: 'TEACHER',
      parents: 'PARENT',
    };
    const targetRole = roleMap[target];
    if (!targetRole) {
      return NextResponse.json({ error: "Noto'g'ri import turi" }, { status: 400 });
    }

    if (
      !(await can(user, 'reports', 'create')) ||
      !(await rolesUserCanManage(user, 'create')).includes(targetRole)
    ) {
      return NextResponse.json(
        { error: "Sizda bu rolni ommaviy yuklash huquqi yo'q" },
        { status: 403 }
      );
    }

    const [branches, groups] = await Promise.all([
      prisma.branch.findMany({ where: { centerId }, select: { id: true, name: true } }),
      targetRole === 'STUDENT'
        ? prisma.group.findMany({
            where: { centerId },
            select: { id: true, name: true, course: { select: { name: true } } },
          })
        : Promise.resolve([]),
    ]);

    const branchByName = new Map(
      branches.map((b) => [b.name.trim().toLowerCase(), b.id])
    );
    const groupByName = new Map(
      groups.map((g) => [g.name.trim().toLowerCase(), g.id])
    );

    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];

    // Tarif cheklovi: o'quvchi va xodimlar soni (ota-onalar hisoblanmaydi)
    const limitKey = targetRole === 'STUDENT' ? 'students' : targetRole === 'PARENT' ? null : 'staff';
    const plan = await getCenterPlan(centerId);
    const maxAllowed = limitKey ? plan.def.limits[limitKey] : null;
    const room = maxAllowed === null || !limitKey ? Infinity : Math.max(0, maxAllowed - (await countUsage(centerId, limitKey)));
    let limitReported = false;
    // Tizim yaratgan parollar faqat shu javobda qaytadi (saqlanmaydi, jurnalga yozilmaydi)
    const credentials: { fullName: string; login: string; password: string }[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullName = joinName(
        pickCol(row, ['ism', 'first_name', 'firstname']),
        pickCol(row, ['familiya', 'last_name', 'lastname']),
        pickCol(row, ['ism-familiya', 'fullname', 'fio'])
      );
      const phoneRes = normalizeOptionalUzPhone(pickCol(row, ['telefon', 'phone', 'tel']));
      if (!phoneRes.ok) {
        skipped++;
        errors.push(`${i + 2}-qator: ${phoneRes.error}`);
        continue;
      }
      const phone = phoneRes.value;
      const emailRaw = pickCol(row, ['email', 'pochta']).toLowerCase();
      const email = emailRaw || null;
      const ageRaw = Number(pickCol(row, ['yoshi', 'yosh', 'age']));
      const age = Number.isFinite(ageRaw) && ageRaw > 0 && ageRaw < 120 ? Math.round(ageRaw) : null;
      const givenPassword = pickCol(row, ['parol', 'password']);
      const branchName = pickCol(row, ['filial', 'branch']).toLowerCase();
      const branchId = branchByName.get(branchName) || user.branchId || branches[0]?.id || null;

      if (!fullName || (!phone && !email)) {
        skipped++;
        errors.push(`${i + 2}-qator: Ism/Familiya va telefon (yoki email) majburiy`);
        continue;
      }

      // Mavjudligini tekshirish
      const existing = await prisma.user.findFirst({
        where: {
          OR: [
            ...(phone ? [{ phone }] : []),
            ...(email ? [{ email }] : []),
          ],
        },
        select: { id: true },
      });

      if (existing) {
        skipped++;
        errors.push(`${i + 2}-qator (${fullName}): Bu telefon/email allaqachon mavjud`);
        continue;
      }

      if (imported >= room) {
        skipped++;
        if (!limitReported && limitKey && maxAllowed !== null) {
          errors.push(`${i + 2}-qatordan boshlab: ${limitErrorMessage(plan.def.name, limitKey, maxAllowed)}`);
          limitReported = true;
        }
        continue;
      }

      if (givenPassword && givenPassword.length < MIN_PASSWORD_LEN) {
        skipped++;
        errors.push(`${i + 2}-qator (${fullName}): ${PASSWORD_TOO_SHORT} (bo'sh qoldirsangiz tizim o'zi yaratadi)`);
        continue;
      }
      const password = givenPassword || generatePassword();
      const passwordHash = await hashPassword(password);
      // Bitta qatordagi xato butun so'rovni yiqitmasin: aks holda yaratilgan parollar yo'qoladi
      const created = await prisma.user
        .create({
          data: { centerId, branchId, fullName, age, phone, email, passwordHash, role: targetRole },
        })
        .catch((error) => {
          console.error('Excel import row error:', error);
          return null;
        });
      if (!created) {
        skipped++;
        errors.push(`${i + 2}-qator (${fullName}): saqlab bo'lmadi`);
        continue;
      }
      imported++;
      if (!givenPassword) credentials.push({ fullName, login: phone || email || '', password });

      try {

        // O'quvchi bo'lsa: guruhga biriktirish va ota-onasini bog'lash
        if (targetRole === 'STUDENT') {
          const groupName = pickCol(row, ['guruh', 'group', 'guruh nomi']).toLowerCase();
          const matchedGroupId = groupByName.get(groupName);
          if (matchedGroupId) {
            // Qo'lda qo'shishdagi qoidalar: sig'im, jadval to'qnashuvi va hisob yozish
            const guard = await enrollGuard(centerId, matchedGroupId, created.id);
            if (guard.ok) {
              await enrollStudent({ centerId, groupId: matchedGroupId, studentId: created.id, startDate: todayYmd(), actorId: user.id });
            } else {
              errors.push(`${i + 2}-qator (${fullName}): o'quvchi qo'shildi, lekin guruhga emas. ${guard.error}`);
            }
          }

          const parentPhoneRes = normalizeOptionalUzPhone(
            pickCol(row, ['ota-ona telefoni', 'ota onasi telefoni', 'parent_phone'])
          );
          if (!parentPhoneRes.ok) errors.push(`${i + 2}-qator: ota-ona telefoni: ${parentPhoneRes.error}`);
          const parentPhone = parentPhoneRes.ok ? parentPhoneRes.value : null;
          if (parentPhone) {
            let parent = await prisma.user.findFirst({
              where: { centerId, phone: parentPhone, role: 'PARENT' },
              select: { id: true },
            });
            if (!parent) {
              const pTaken = await prisma.user.findUnique({
                where: { phone: parentPhone },
                select: { id: true },
              });
              if (!pTaken) {
                const pName =
                  joinName(
                    pickCol(row, ['ota-ona ismi', 'parent_first_name']),
                    pickCol(row, ['ota-ona familiyasi', 'parent_last_name']),
                    pickCol(row, ['ota-ona', 'parent_name'])
                  ) || `${fullName} (Ota-ona)`;
                const parentPassword = generatePassword();
                parent = await prisma.user.create({
                  data: {
                    centerId,
                    branchId,
                    fullName: pName,
                    phone: parentPhone,
                    passwordHash: await hashPassword(parentPassword),
                    role: 'PARENT',
                  },
                  select: { id: true },
                });
                credentials.push({ fullName: pName, login: parentPhone, password: parentPassword });
              }
            }
            if (parent) {
              await prisma.parentStudent.createMany({
                data: [{ centerId, parentId: parent.id, studentId: created.id }],
                skipDuplicates: true,
              });
            }
          }
        }

        // Ota-ona bo'lsa: farzandi telefoni bo'yicha bog'lash
        if (targetRole === 'PARENT') {
          const childPhoneRes = normalizeOptionalUzPhone(
            pickCol(row, ['farzandi telefoni', 'oquvchi telefoni', 'student_phone'])
          );
          if (!childPhoneRes.ok) errors.push(`${i + 2}-qator: farzand telefoni: ${childPhoneRes.error}`);
          const childPhone = childPhoneRes.ok ? childPhoneRes.value : null;
          if (childPhone) {
            const child = await prisma.user.findFirst({
              where: { centerId, phone: childPhone, role: 'STUDENT' },
              select: { id: true },
            });
            if (child) {
              await prisma.parentStudent.createMany({
                data: [{ centerId, parentId: created.id, studentId: child.id }],
                skipDuplicates: true,
              });
            }
          }
        }
      } catch (error) {
        console.error('Excel import link error:', error);
        errors.push(`${i + 2}-qator (${fullName}): qo'shildi, lekin guruh yoki ota-ona bog'lanmadi`);
      }
    }

    if (targetRole === 'STUDENT' && imported) await ensureStudentCodesSafe(centerId);
    return NextResponse.json(
      { imported, skipped, errors: errors.slice(0, 10), credentials },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Excel import error:', error);
    return NextResponse.json(
      { error: "Excel faylni yuklashda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}
