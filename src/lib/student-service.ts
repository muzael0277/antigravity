/**
 * O'quvchilar bo'limining server qismi (DB bilan): ro'yxat va hisoblagichlar, profil,
 * holat o'zgartirish, filialga ko'chirish, shartnoma yaratish va kirish kartasi parolini yangilash.
 * Qoidalar sof modullarda: student-profile.ts, student-filters.ts, custom-fields.ts, contract-template.ts.
 * Hamma so'rov `centerId` bo'yicha cheklanadi: markazdan tashqari ma'lumotga kirib bo'lmaydi.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import { pickPersonalPrice, resolvePricing, tashkentYmd } from '@/lib/billing';
import { BillingError, getBalance, getBalances, leaveGroup, todayYmd } from '@/lib/billing-service';
import { formatMoney } from '@/lib/money-input';
import {
  type StudentFacts,
  type StudentFilter,
  type StudentSort,
  compareStudents,
  countByFilter,
  matchesFilter,
  matchesQuery,
  paginate,
} from '@/lib/student-filters';
import {
  GUARDIAN_RELATION_LABELS,
  type GuardianRelation,
  type StudentStatusValue,
  ageFromBirthDate,
  checkStatusChange,
  requiresNoGroups,
} from '@/lib/student-profile';
import { sanitizeStored, type CustomValues } from '@/lib/custom-fields';
import { formatContractNumber, nextContractSeq, stampContractNumber } from '@/lib/contract-template';
import { generatePassword } from '@/lib/login-card';

// ---------------------------------------------------------------------------
// Umumiy yordamchilar
// ---------------------------------------------------------------------------

export function photoUrl(studentId: string, photoPath: string | null | undefined): string | null {
  // Fayl yangilanganda yo'l o'zgaradi: `v` brauzer keshini yangilaydi
  return photoPath ? `/api/students/${studentId}/photo?v=${encodeURIComponent(photoPath.slice(-10))}` : null;
}

/** "2026-03-05" -> "05.03.2026" */
export function ymdToDisplay(ymd: string | null | undefined): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}.${m}.${y}`;
}

// ---------------------------------------------------------------------------
// Ro'yxat
// ---------------------------------------------------------------------------

export interface StudentRow extends StudentFacts {
  id: string;
  fullName: string;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  studentCode: string | null;
  isActive: boolean;
  createdAt: Date;
  /** Ko'rsatiladigan ro'yxatdan o'tgan sana: kiritilgan bo'lmasa yaratilgan sana (Toshkent) */
  registeredOn: string;
  birthDate: string | null;
  gradeLevel: string | null;
  shift: string | null;
  gender: string | null;
  branchId: string | null;
  branchName: string | null;
  tags: string[];
  photoPath: string | null;
  groups: Array<{ id: string; name: string; frozen: boolean }>;
}

/** Markazdagi barcha o'quvchilar va ularning filtr faktlari (5 ta so'rov, o'quvchi soniga bog'liq emas) */
export async function loadStudentRows(centerId: string, withBalance: boolean): Promise<StudentRow[]> {
  const today = todayYmd();
  const [students, enrollments, freezes, prices, balances] = await Promise.all([
    prisma.user.findMany({
      where: { centerId, role: 'STUDENT' },
      select: {
        id: true,
        fullName: true,
        phone: true,
        phone2: true,
        email: true,
        studentCode: true,
        studentStatus: true,
        isActive: true,
        createdAt: true,
        registeredOn: true,
        birthDate: true,
        gradeLevel: true,
        shift: true,
        gender: true,
        branchId: true,
        branch: { select: { name: true } },
        tags: true,
        photoPath: true,
      },
    }),
    // Faqat faol guruhlardagi a'zolik hisobga olinadi (arxivdagi guruh o'quvchini "guruhli" qilmaydi)
    prisma.groupStudent.findMany({
      where: { centerId, group: { isActive: true } },
      select: { studentId: true, groupId: true, group: { select: { name: true } } },
    }),
    prisma.groupFreeze.findMany({
      where: { centerId, cancelledAt: null, fromDate: { lte: today }, toDate: { gte: today } },
      select: { studentId: true, groupId: true },
    }),
    prisma.studentPrice.findMany({
      where: {
        centerId,
        validFrom: { lte: today },
        OR: [{ validTo: null }, { validTo: { gte: today } }],
      },
      select: { studentId: true, groupId: true },
    }),
    withBalance ? getBalances(centerId) : Promise.resolve(null),
  ]);

  const key = (studentId: string, groupId: string) => `${studentId}:${groupId}`;
  const enrolled = new Set<string>();
  const groupsOf = new Map<string, Array<{ id: string; name: string }>>();
  for (const e of enrollments) {
    enrolled.add(key(e.studentId, e.groupId));
    const list = groupsOf.get(e.studentId) ?? [];
    list.push({ id: e.groupId, name: e.group.name });
    groupsOf.set(e.studentId, list);
  }
  // Muzlatish va chegirma faqat hozir a'zo bo'lgan guruhlar uchun hisobga olinadi
  const frozen = new Set(freezes.map((f) => key(f.studentId, f.groupId)).filter((k) => enrolled.has(k)));
  const discounted = new Set<string>();
  for (const p of prices) if (enrolled.has(key(p.studentId, p.groupId))) discounted.add(p.studentId);

  return students.map((s) => {
    const groups = (groupsOf.get(s.id) ?? []).map((g) => ({ ...g, frozen: frozen.has(key(s.id, g.id)) }));
    return {
      id: s.id,
      fullName: s.fullName,
      phone: s.phone,
      phone2: s.phone2,
      email: s.email,
      studentCode: s.studentCode,
      isActive: s.isActive,
      createdAt: s.createdAt,
      registeredOn: s.registeredOn ?? tashkentYmd(s.createdAt),
      birthDate: s.birthDate,
      gradeLevel: s.gradeLevel,
      shift: s.shift,
      gender: s.gender,
      branchId: s.branchId,
      branchName: s.branch?.name ?? null,
      tags: s.tags,
      photoPath: s.photoPath,
      groups,
      status: s.studentStatus,
      activeGroups: groups.length,
      frozenGroups: groups.filter((g) => g.frozen).length,
      hasDiscount: discounted.has(s.id),
      balance: balances ? (balances.get(s.id)?.balance ?? 0) : null,
    };
  });
}

export interface StudentListQuery {
  filter: StudentFilter;
  q: string;
  sort: StudentSort;
  page: unknown;
  pageSize: unknown;
  branchId?: string | null;
  tag?: string | null;
}

export function toListItem(r: StudentRow, today: string) {
  return {
    id: r.id,
    fullName: r.fullName,
    phone: r.phone,
    studentCode: r.studentCode,
    status: r.status,
    isActive: r.isActive,
    branchName: r.branchName,
    gradeLevel: r.gradeLevel,
    age: ageFromBirthDate(r.birthDate, today),
    tags: r.tags,
    photoUrl: photoUrl(r.id, r.photoPath),
    groups: r.groups,
    hasDiscount: r.hasDiscount,
    balance: r.balance,
    registeredOn: r.registeredOn,
  };
}

export async function listStudents(centerId: string, query: StudentListQuery, withBalance: boolean) {
  const today = todayYmd();
  const all = await loadStudentRows(centerId, withBalance);

  // Filial va teg doirasi: sonlar ham shu doira bo'yicha chiqadi
  let scope = all;
  if (query.branchId) scope = scope.filter((r) => r.branchId === query.branchId);
  const tag = query.tag?.trim().toLocaleLowerCase('uz');
  if (tag) scope = scope.filter((r) => r.tags.some((t) => t.toLocaleLowerCase('uz') === tag));

  const counts = countByFilter(scope);
  const searching = query.q.trim().length > 0;
  // Qidiruv paytida arxivdagi o'quvchilar ham topiladi ("Hammasi" arxivni ko'rsatmaydi)
  let rows = scope.filter((r) => matchesFilter(query.filter, r, { includeArchived: searching }));
  if (searching) rows = rows.filter((r) => matchesQuery(r, query.q));
  rows.sort(compareStudents(query.sort));
  const page = paginate(rows, query.page, query.pageSize);

  // Teglar ro'yxati (filtr uchun): butun markaz bo'yicha, ko'pi bilan 60 ta
  const tagCounts = new Map<string, number>();
  for (const r of all) for (const t of r.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uz'))
    .slice(0, 60)
    .map(([name, count]) => ({ name, count }));

  return {
    ...page,
    items: page.items.map((r) => toListItem(r, today)),
    counts,
    tags,
  };
}

// ---------------------------------------------------------------------------
// Profil
// ---------------------------------------------------------------------------

export async function listFieldDefs(centerId: string) {
  return prisma.customFieldDef.findMany({
    where: { centerId, entity: 'STUDENT' },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, key: true, label: true, type: true, options: true, required: true, isActive: true, sortOrder: true },
  });
}

export async function loadStudentProfile(centerId: string, studentId: string, withBalance: boolean) {
  const today = todayYmd();
  const s = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: {
      id: true,
      fullName: true,
      phone: true,
      phone2: true,
      email: true,
      studentCode: true,
      birthDate: true,
      gender: true,
      address: true,
      school: true,
      gradeLevel: true,
      shift: true,
      registeredOn: true,
      photoPath: true,
      studentStatus: true,
      statusChangedAt: true,
      statusReason: true,
      isActive: true,
      createdAt: true,
      tags: true,
      customFields: true,
      branch: { select: { id: true, name: true } },
    },
  });
  if (!s) return null;

  const [defs, guardians, parents, enrollments, freezes, noteCount, documentCount, balance] = await Promise.all([
    listFieldDefs(centerId),
    prisma.studentGuardian.findMany({
      where: { centerId, studentId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.parentStudent.findMany({
      where: { centerId, studentId },
      select: { parent: { select: { id: true, fullName: true, phone: true, email: true, isActive: true } } },
    }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId },
      orderBy: { joinedAt: 'asc' },
      select: {
        id: true,
        joinedAt: true,
        group: {
          select: {
            id: true,
            name: true,
            isActive: true,
            daysOfWeek: true,
            startTime: true,
            endTime: true,
            branch: { select: { id: true, name: true } },
            course: { select: { name: true } },
            teacher: { select: { fullName: true } },
          },
        },
      },
    }),
    prisma.groupFreeze.findMany({
      where: { centerId, studentId, cancelledAt: null, toDate: { gte: today } },
      orderBy: { fromDate: 'asc' },
      select: { id: true, groupId: true, fromDate: true, toDate: true, reason: true },
    }),
    prisma.studentNote.count({ where: { centerId, studentId } }),
    prisma.studentDocument.count({ where: { centerId, studentId } }),
    withBalance ? getBalance(centerId, studentId) : Promise.resolve(null),
  ]);

  const values: CustomValues = sanitizeStored(s.customFields);
  // Faolsiz maydon faqat qiymati bor bo'lsa ko'rsatiladi (tarix yo'qolmasin)
  const visibleDefs = defs.filter((d) => d.isActive || values[d.key] !== undefined);

  return {
    student: {
      id: s.id,
      fullName: s.fullName,
      phone: s.phone,
      phone2: s.phone2,
      email: s.email,
      studentCode: s.studentCode,
      birthDate: s.birthDate,
      age: ageFromBirthDate(s.birthDate, today),
      gender: s.gender,
      address: s.address,
      school: s.school,
      gradeLevel: s.gradeLevel,
      shift: s.shift,
      registeredOn: s.registeredOn,
      registeredOnShown: s.registeredOn ?? tashkentYmd(s.createdAt),
      branch: s.branch,
      photoUrl: photoUrl(s.id, s.photoPath),
      status: s.studentStatus,
      statusChangedAt: s.statusChangedAt,
      statusReason: s.statusReason,
      isActive: s.isActive,
      createdAt: s.createdAt,
      tags: s.tags,
      customFields: values,
    },
    fieldDefs: visibleDefs,
    guardians,
    parentAccounts: parents.map((p) => p.parent),
    groups: enrollments.map((e) => ({
      enrollmentId: e.id,
      joinedAt: tashkentYmd(e.joinedAt),
      ...e.group,
      freezes: freezes.filter((f) => f.groupId === e.group.id),
    })),
    counts: {
      groups: enrollments.length,
      guardians: guardians.length,
      notes: noteCount,
      documents: documentCount,
    },
    balance,
  };
}

// ---------------------------------------------------------------------------
// Holatni o'zgartirish (arxivlash, bitirish, tiklash, sinov)
// ---------------------------------------------------------------------------

export type StatusResult =
  | {
      ok: true;
      from: StudentStatusValue;
      to: StudentStatusValue;
      reason: string | null;
      leftGroups: string[];
    }
  | { ok: false; error: string; status: number; code?: string; groups?: string[] };

/**
 * Akademik holatni o'zgartiradi. Arxivlash/bitirishda o'quvchi guruhlardan avval chiqariladi
 * (har bir guruhdan chiqish mavjud `leaveGroup` orqali: hisoblar to'g'rilanadi, tarix qoladi).
 * Hisob faolligi (`isActive`) o'zgarmaydi: u mustaqil.
 */
export async function changeStudentStatus(params: {
  centerId: string;
  studentId: string;
  to: unknown;
  reason?: unknown;
  leaveGroups?: boolean;
  actorId: string;
}): Promise<StatusResult> {
  const { centerId, studentId, actorId } = params;
  const student = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: { studentStatus: true },
  });
  if (!student) return { ok: false, error: "O'quvchi topilmadi", status: 404 };

  const memberships = await prisma.groupStudent.findMany({
    where: { centerId, studentId },
    select: { groupId: true, group: { select: { name: true, isActive: true } } },
  });
  const activeNames = memberships.filter((m) => m.group.isActive).map((m) => m.group.name);

  const check = checkStatusChange({
    from: student.studentStatus,
    to: params.to,
    reason: params.reason,
    activeGroupCount: activeNames.length,
    leaveGroups: params.leaveGroups,
  });
  if (!check.ok) {
    return { ok: false, error: check.error, status: check.status, code: check.code, groups: check.code === 'HAS_GROUPS' ? activeNames : undefined };
  }

  const leftGroups: string[] = [];
  if (requiresNoGroups(check.to)) {
    const lastDay = todayYmd();
    // Ketma-ket: har bir guruhdan chiqish hisoblarni to'g'rilaydi. Oraliq xato bo'lsa holat o'zgarmaydi
    // va amalni takrorlash mumkin (qolgan a'zoliklar qayta o'qiladi).
    for (const m of memberships) {
      try {
        await leaveGroup({ centerId, groupId: m.groupId, studentId, lastDay, actorId });
        leftGroups.push(m.group.name);
      } catch (e) {
        // Boshqa so'rov allaqachon chiqargan bo'lsa (a'zolik topilmadi yoki o'chirishga ulgurilmadi), e'tiborsiz
        if (e instanceof BillingError && e.status === 404) continue;
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') continue;
        throw e;
      }
    }
  }

  // Parallel o'zgarishdan himoya: faqat o'qilgan holat hali o'zgarmagan bo'lsa yoziladi
  const done = await prisma.user.updateMany({
    where: { id: studentId, centerId, role: 'STUDENT', studentStatus: student.studentStatus },
    data: { studentStatus: check.to, statusChangedAt: new Date(), statusReason: check.reason },
  });
  if (done.count === 0) {
    return { ok: false, error: "O'quvchi holati boshqa foydalanuvchi tomonidan o'zgartirilgan. Sahifani yangilang", status: 409 };
  }
  return { ok: true, from: student.studentStatus, to: check.to, reason: check.reason, leftGroups };
}

// ---------------------------------------------------------------------------
// Filialga ko'chirish
// ---------------------------------------------------------------------------

/**
 * O'quvchining asosiy filialini o'zgartiradi. Guruhdagi a'zolik, to'lov va hisoblar o'zgarmaydi
 * (ular o'z filialini saqlaydi): moliyaviy tarix qayta yozilmaydi. Boshqa filial guruhlarida
 * bo'lsa, ogohlantiriladi va tasdiq so'raladi.
 */
export async function transferStudentBranch(params: {
  centerId: string;
  studentId: string;
  toBranchId: string;
  confirm: boolean;
}) {
  const { centerId, studentId, toBranchId, confirm } = params;
  const [student, branch, memberships] = await Promise.all([
    prisma.user.findFirst({
      where: { id: studentId, centerId, role: 'STUDENT' },
      select: { branchId: true, branch: { select: { name: true } } },
    }),
    prisma.branch.findFirst({ where: { id: toBranchId, centerId }, select: { id: true, name: true } }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId, group: { isActive: true } },
      select: { group: { select: { name: true, branchId: true } } },
    }),
  ]);
  if (!student) return { ok: false as const, status: 404, error: "O'quvchi topilmadi" };
  if (!branch) return { ok: false as const, status: 400, error: 'Tanlangan filial topilmadi' };
  if (student.branchId === branch.id) return { ok: false as const, status: 400, error: "O'quvchi allaqachon shu filialda" };

  const elsewhere = memberships.filter((m) => m.group.branchId !== branch.id).map((m) => m.group.name);
  if (elsewhere.length > 0 && !confirm) {
    return {
      ok: false as const,
      status: 409,
      needsConfirm: true,
      groups: elsewhere,
      error: `O'quvchi boshqa filial guruhlarida: ${elsewhere.join(', ')}. Ular o'z joyida qoladi. Davom etasizmi?`,
    };
  }
  await prisma.user.update({ where: { id: studentId }, data: { branchId: branch.id } });
  return { ok: true as const, from: student.branch?.name ?? null, to: branch.name, groupsElsewhere: elsewhere };
}

// ---------------------------------------------------------------------------
// Shartnoma
// ---------------------------------------------------------------------------

/** Shartnoma matni uchun o'rinbosar qiymatlari (hammasi matn) */
export async function buildContractVars(centerId: string, studentId: string, centerName: string) {
  const today = todayYmd();
  const [center, student, guardians, enrollments, prices] = await Promise.all([
    prisma.center.findUnique({ where: { id: centerId }, select: { address: true, phone: true } }),
    prisma.user.findFirst({
      where: { id: studentId, centerId, role: 'STUDENT' },
      select: { fullName: true, studentCode: true, birthDate: true, phone: true, address: true },
    }),
    prisma.studentGuardian.findMany({
      where: { centerId, studentId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      take: 1,
    }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId, group: { isActive: true } },
      select: {
        group: {
          select: {
            id: true,
            name: true,
            daysOfWeek: true,
            startTime: true,
            endTime: true,
            pricingType: true,
            price: true,
            packageLessons: true,
            course: {
              select: { name: true, pricingType: true, monthlyFee: true, lessonPrice: true, packagePrice: true, packageLessons: true },
            },
            teacher: { select: { fullName: true } },
          },
        },
      },
    }),
    prisma.studentPrice.findMany({ where: { centerId, studentId } }),
  ]);
  if (!student) return null;

  const unitLabel = { MONTHLY: 'oyiga', PER_LESSON: 'har bir dars uchun', PACKAGE: 'paket uchun' } as const;
  const lines = enrollments.map(({ group: g }) => {
    const personal = pickPersonalPrice(
      prices.filter((p) => p.groupId === g.id),
      today
    );
    const pricing = resolvePricing({ course: g.course, group: g, personal });
    return `• ${g.name} (${g.course.name}), ${g.daysOfWeek} ${g.startTime}–${g.endTime}, o'qituvchi: ${g.teacher.fullName}. Narxi: ${formatMoney(pricing.unitPrice)} so'm ${unitLabel[pricing.pricingType]}`;
  });

  const g = guardians[0];
  const payerName = g
    ? `${g.fullName} (${GUARDIAN_RELATION_LABELS[g.relation as GuardianRelation] ?? GUARDIAN_RELATION_LABELS.OTHER})`
    : student.fullName;
  return {
    date: ymdToDisplay(today),
    centerName,
    centerAddress: center?.address ?? '',
    centerPhone: center?.phone ?? '',
    studentName: student.fullName,
    studentCode: student.studentCode ?? '',
    studentBirthDate: ymdToDisplay(student.birthDate),
    studentPhone: student.phone ?? '',
    studentAddress: student.address ?? '',
    payerName,
    payerPhone: g?.phone ?? student.phone ?? '',
    groupsList: lines.length ? lines.join('\n') : "(guruh hali biriktirilmagan)",
  } satisfies Record<string, string>;
}

/**
 * Shartnomani saqlaydi: raqam markaz bo'yicha ketma-ket beriladi (SH-2026-0001). Raqam berish va yozish
 * bitta tranzaksiyada, markaz bo'yicha qulf ostida: bir vaqtda ikki shartnoma bir xil raqam olmaydi
 * ((center_id, number) unikal kaliti ikkinchi himoya).
 */
export async function createContractDocument(params: {
  centerId: string;
  studentId: string;
  title: string;
  content: string;
  actor: { id: string; fullName: string | null };
}) {
  const { centerId, studentId, title, content, actor } = params;
  const year = Number(todayYmd().slice(0, 4));
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`contract:${centerId}`}, 0))`;
        const existing = await tx.studentDocument.findMany({
          where: { centerId, number: { startsWith: `SH-${year}-` } },
          select: { number: true },
        });
        const number = formatContractNumber(year, nextContractSeq(existing.map((e) => e.number), year));
        return tx.studentDocument.create({
          data: {
            centerId,
            studentId,
            kind: 'CONTRACT',
            title,
            number,
            content: stampContractNumber(content, number),
            createdById: actor.id,
            createdByName: actor.fullName,
          },
        });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 4) continue;
      throw e;
    }
  }
}

// ---------------------------------------------------------------------------
// Kirish kartasi
// ---------------------------------------------------------------------------

/**
 * Yangi bir martalik parol yaratadi va saqlaydi (faqat xesh). Eski parol va barcha ochiq sessiyalar
 * bekor bo'ladi. Parol FAQAT qaytariladi: bazaga ochiq ko'rinishda yozilmaydi va jurnalga tushmaydi.
 */
export async function resetLoginPassword(centerId: string, studentId: string) {
  const target = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: { sessionVersion: true },
  });
  if (!target) return null;
  const password = generatePassword();
  await prisma.user.update({
    where: { id: studentId },
    data: { passwordHash: await hashPassword(password), sessionVersion: (target.sessionVersion ?? 0) + 1 },
  });
  return password;
}
