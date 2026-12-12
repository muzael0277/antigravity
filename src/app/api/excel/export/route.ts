import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { buildWorkbookBuffer, splitFullName } from '@/lib/excel';
import {
  isMonthString,
  localDateString,
  localMonthString,
  monthRangeUtc,
  tashkentNow,
} from '@/lib/dates';

function xlsxResponse(buffer: Buffer, filename: string) {
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

const HW_LABELS: Record<string, string> = {
  EXCELLENT: "A'lo",
  GOOD: 'Yaxshi',
  UNSATISFACTORY: 'Qoniqarsiz',
};

const ATT_LABELS: Record<string, string> = {
  PRESENT: 'Keldi',
  LATE: 'Kechikdi',
  ABSENT: 'Kelmadi',
};

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const type = searchParams.get('type') || '';
  const centerId = user.centerId;

  // 1. Shablon yuklab olish
  if (type === 'template') {
    const target = searchParams.get('target') || 'students';
    if (target === 'students') {
      const buf = await buildWorkbookBuffer([
        {
          name: "O'quvchilar shabloni",
          rows: [
            {
              Ism: 'Ali',
              Familiya: 'Valiyev',
              Yoshi: 16,
              Telefon: '+998901234567',
              Kurs: 'English IELTS',
              Guruh: 'IELTS-1',
              'Ota-ona ismi': 'Karim',
              'Ota-ona familiyasi': 'Valiyev',
              'Ota-ona telefoni': '+998907654321',
              Filial: 'Asosiy filial',
              Parol: '123456',
            },
          ],
        },
      ]);
      return xlsxResponse(buf, 'shablon_oquvchilar.xlsx');
    }
    if (target === 'teachers') {
      const buf = await buildWorkbookBuffer([
        {
          name: "O'qituvchilar shabloni",
          rows: [
            {
              Ism: 'Dilnoza',
              Familiya: 'Karimova',
              Yoshi: 27,
              Telefon: '+998901112233',
              Email: 'dilnoza@example.com',
              Filial: 'Asosiy filial',
              Parol: '123456',
            },
          ],
        },
      ]);
      return xlsxResponse(buf, 'shablon_oqituvchilar.xlsx');
    }
    if (target === 'parents') {
      const buf = await buildWorkbookBuffer([
        {
          name: 'Ota-onalar shabloni',
          rows: [
            {
              Ism: 'Karim',
              Familiya: 'Valiyev',
              Telefon: '+998907654321',
              Email: '',
              'Farzandi telefoni': '+998901234567',
              Filial: 'Asosiy filial',
              Parol: '123456',
            },
          ],
        },
      ]);
      return xlsxResponse(buf, 'shablon_ota_onalar.xlsx');
    }
    if (target === 'leads') {
      const buf = await buildWorkbookBuffer([
        {
          name: 'Lidlar shabloni',
          rows: [
            {
              Ism: 'Sardor',
              Familiya: 'Toshmatov',
              Telefon: '+998905554433',
              Kurs: 'Frontend React',
              Manba: 'INSTAGRAM',
              Izoh: 'Kechki guruhga qiziqmoqda',
            },
          ],
        },
      ]);
      return xlsxResponse(buf, 'shablon_lidlar.xlsx');
    }
    if (target === 'quiz') {
      const buf = await buildWorkbookBuffer([
        {
          name: 'Test savollari shabloni',
          rows: [
            {
              Savol: '2 + 2 * 2 nechaga teng?',
              A: '4',
              B: '6',
              C: '8',
              D: '10',
              "To'g'ri javob": 'B',
            },
            {
              Savol: 'Choose the correct form: She ___ to school every day.',
              A: 'go',
              B: 'goes',
              C: 'going',
              D: 'gone',
              "To'g'ri javob": 'B',
            },
          ],
        },
      ]);
      return xlsxResponse(buf, 'shablon_test_savollari.xlsx');
    }
    return NextResponse.json({ error: "Noto'g'ri shablon turi" }, { status: 400 });
  }

  // 2. O'quvchilar eksporti
  if (type === 'students') {
    if (!hasPermission(user.role, 'users:view')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const students = await prisma.user.findMany({
      where: { centerId, role: 'STUDENT' },
      orderBy: { createdAt: 'desc' },
      include: {
        branch: { select: { name: true } },
        enrollments: {
          include: {
            group: {
              include: {
                course: { select: { name: true } },
                room: { select: { name: true } },
              },
            },
          },
        },
        studentLinks: {
          include: { parent: { select: { fullName: true, phone: true } } },
        },
      },
    });
    const rows = students.map((s) => {
      const { firstName, lastName } = splitFullName(s.fullName);
      const courses = s.enrollments.map((e) => e.group.course.name).join(', ');
      const groups = s.enrollments.map((e) => e.group.name).join(', ');
      const rooms = s.enrollments
        .map((e) => e.group.room?.name)
        .filter(Boolean)
        .join(', ');
      const parentNames = s.studentLinks.map((l) => l.parent.fullName).join(', ');
      const parentPhones = s.studentLinks
        .map((l) => l.parent.phone)
        .filter(Boolean)
        .join(', ');
      return {
        Ism: firstName,
        Familiya: lastName,
        Yoshi: s.age ?? '',
        Telefon: s.phone ?? '',
        Email: s.email ?? '',
        Kurs: courses,
        Guruh: groups,
        Xona: rooms,
        'Ota-ona': parentNames,
        'Ota-ona telefoni': parentPhones,
        Filial: s.branch?.name ?? '',
      };
    });
    return xlsxResponse(
      await buildWorkbookBuffer([{ name: "O'quvchilar", rows }]),
      `oquvchilar_${localDateString(tashkentNow())}.xlsx`
    );
  }

  // 3. O'qituvchilar eksporti
  if (type === 'teachers') {
    if (!hasPermission(user.role, 'users:view')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const teachers = await prisma.user.findMany({
      where: { centerId, role: 'TEACHER' },
      orderBy: { createdAt: 'desc' },
      include: {
        branch: { select: { name: true } },
        teachingGroups: {
          include: {
            course: { select: { name: true } },
            room: { select: { name: true } },
          },
        },
      },
    });
    const rows = teachers.map((t) => {
      const { firstName, lastName } = splitFullName(t.fullName);
      return {
        Ism: firstName,
        Familiya: lastName,
        Yoshi: t.age ?? '',
        Telefon: t.phone ?? '',
        Email: t.email ?? '',
        Kurslar: t.teachingGroups.map((g) => g.course.name).join(', '),
        Guruhlar: t.teachingGroups.map((g) => g.name).join(', '),
        Xonalar: t.teachingGroups
          .map((g) => g.room?.name)
          .filter(Boolean)
          .join(', '),
        Filial: t.branch?.name ?? '',
      };
    });
    return xlsxResponse(
      await buildWorkbookBuffer([{ name: "O'qituvchilar", rows }]),
      `oqituvchilar_${localDateString(tashkentNow())}.xlsx`
    );
  }

  // 4. Ota-onalar eksporti
  if (type === 'parents') {
    if (!hasPermission(user.role, 'users:view')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const parents = await prisma.user.findMany({
      where: { centerId, role: 'PARENT' },
      orderBy: { createdAt: 'desc' },
      include: {
        branch: { select: { name: true } },
        parentLinks: {
          include: { student: { select: { fullName: true, phone: true } } },
        },
      },
    });
    const rows = parents.map((p) => {
      const { firstName, lastName } = splitFullName(p.fullName);
      return {
        Ism: firstName,
        Familiya: lastName,
        Telefon: p.phone ?? '',
        Email: p.email ?? '',
        Farzandlari: p.parentLinks.map((l) => l.student.fullName).join(', '),
        'Farzandi telefoni': p.parentLinks
          .map((l) => l.student.phone)
          .filter(Boolean)
          .join(', '),
        Filial: p.branch?.name ?? '',
      };
    });
    return xlsxResponse(
      await buildWorkbookBuffer([{ name: 'Ota-onalar', rows }]),
      `ota_onalar_${localDateString(tashkentNow())}.xlsx`
    );
  }

  // 5. Lidlar eksporti
  if (type === 'leads') {
    if (!hasPermission(user.role, 'leads:view')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const leads = await prisma.lead.findMany({
      where: { centerId },
      orderBy: { createdAt: 'desc' },
    });
    const rows = leads.map((l) => {
      const { firstName, lastName } = splitFullName(l.fullName);
      return {
        Ism: firstName,
        Familiya: lastName,
        Telefon: l.phone,
        Kurs: l.courseName ?? '',
        Manba: l.source,
        Bosqich: l.status,
        Izoh: l.notes ?? '',
      };
    });
    return xlsxResponse(
      await buildWorkbookBuffer([{ name: 'Lidlar', rows }]),
      `lidlar_${localDateString(tashkentNow())}.xlsx`
    );
  }

  // 6. Moliya eksporti (To'lovlar + Xarajatlar + Qarzdorlar)
  if (type === 'finance') {
    if (!hasPermission(user.role, 'finance:view')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const rawMonth = searchParams.get('month');
    const month = isMonthString(rawMonth)
      ? rawMonth
      : localMonthString(tashkentNow());
    const { start, end } = monthRangeUtc(month);

    const [payments, expenses, students] = await Promise.all([
      prisma.payment.findMany({
        where: { centerId, forMonth: month },
        orderBy: { paidAt: 'desc' },
        include: { student: { select: { fullName: true, phone: true } } },
      }),
      prisma.expense.findMany({
        where: { centerId, spentAt: { gte: start, lt: end } },
        orderBy: { spentAt: 'desc' },
        include: { teacher: { select: { fullName: true } } },
      }),
      prisma.user.findMany({
        where: { centerId, role: 'STUDENT', isActive: true },
        select: {
          fullName: true,
          phone: true,
          enrollments: {
            where: { group: { isActive: true } },
            select: { group: { select: { course: { select: { monthlyFee: true } } } } },
          },
          studentPayments: {
            where: { forMonth: month },
            select: { amount: true, discount: true },
          },
        },
      }),
    ]);

    const paymentRows = payments.map((p) => {
      const { firstName, lastName } = splitFullName(p.student.fullName);
      return {
        Ism: firstName,
        Familiya: lastName,
        Telefon: p.student.phone ?? '',
        Summa: p.amount,
        Chegirma: p.discount,
        Usul: p.method,
        Oy: p.forMonth,
        Sana: localDateString(p.paidAt),
      };
    });

    const expenseRows = expenses.map((e) => ({
      Nomi: e.title,
      Turi: e.category,
      "O'qituvchi": e.teacher?.fullName ?? '',
      Summa: e.amount,
      Sana: localDateString(e.spentAt),
    }));

    const debtorRows = students
      .map((s) => {
        const expected = s.enrollments.reduce(
          (sum, en) => sum + en.group.course.monthlyFee,
          0
        );
        const paid = s.studentPayments.reduce(
          (sum, p) => sum + p.amount + p.discount,
          0
        );
        const debt = Math.max(0, expected - paid);
        const { firstName, lastName } = splitFullName(s.fullName);
        return {
          Ism: firstName,
          Familiya: lastName,
          Telefon: s.phone ?? '',
          "Oylik to'lov": expected,
          "To'langan": paid,
          Qarz: debt,
        };
      })
      .filter((d) => d.Qarz > 0);

    return xlsxResponse(
      await buildWorkbookBuffer([
        { name: "To'lovlar", rows: paymentRows },
        { name: 'Xarajatlar', rows: expenseRows },
        { name: 'Qarzdorlar', rows: debtorRows },
      ]),
      `moliya_${month}.xlsx`
    );
  }

  // 7. Davomat eksporti
  if (type === 'attendance') {
    if (!hasPermission(user.role, 'attendance:mark')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const groupId = searchParams.get('groupId') || '';
    if (!groupId) {
      return NextResponse.json({ error: 'Guruhni tanlang' }, { status: 400 });
    }
    const group = await prisma.group.findFirst({
      where: {
        id: groupId,
        centerId,
        ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}),
      },
      include: {
        lessonSessions: {
          orderBy: { lessonDate: 'desc' },
          include: {
            attendances: {
              include: { student: { select: { fullName: true, phone: true } } },
            },
          },
        },
      },
    });
    if (!group) {
      return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    }
    const rows: Record<string, string | number>[] = [];
    for (const lesson of group.lessonSessions) {
      for (const att of lesson.attendances) {
        const { firstName, lastName } = splitFullName(att.student.fullName);
        rows.push({
          Sana: lesson.lessonDate,
          Mavzu: lesson.topic ?? '',
          Ism: firstName,
          Familiya: lastName,
          Holat: ATT_LABELS[att.status] || att.status,
          'Ball (1-10)': att.score ?? '',
          'Uy vazifasi': att.homeworkGrade
            ? HW_LABELS[att.homeworkGrade] || att.homeworkGrade
            : '',
          Izoh: att.comment ?? '',
        });
      }
    }
    return xlsxResponse(
      await buildWorkbookBuffer([{ name: 'Davomat', rows }]),
      `davomat_${group.name.replace(/\s+/g, '_')}.xlsx`
    );
  }

  return NextResponse.json({ error: "Noto'g'ri eksport turi" }, { status: 400 });
}
