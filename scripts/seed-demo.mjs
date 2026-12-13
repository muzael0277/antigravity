// Demo markaz yaratadi: to'liq ma'lumotli, barcha rollar bilan.
// Ishlatish:  node scripts/seed-demo.mjs
// Qayta yaratish (eski demo o'chib, yangisi yoziladi): node scripts/seed-demo.mjs --reset
// Faqat DEMO ma'lumotlarga tegadi: slug "demo-markaz" va demoadmin email.
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const ADMIN_EMAIL = 'demoadmin@lxcrm.demo';
const ADMIN_PASSWORD = 'demoadmin';
const STAFF_PASSWORD = 'demo12345';
const SLUG = 'demo-markaz';

const reset = process.argv.includes('--reset');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const daysAgo = (n) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
};

async function main() {
  const existing = await prisma.center.findUnique({ where: { slug: SLUG } });
  const existingAdmin = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });

  if ((existing || existingAdmin) && !reset) {
    console.log('Demo allaqachon mavjud. Qayta yaratish uchun --reset bilan ishga tushiring.');
    return;
  }

  // Eski demo ma'lumotlarni tozalash (faqat demo markaz va demo email).
  if (existing) {
    await prisma.group.deleteMany({ where: { centerId: existing.id } });
    await prisma.center.delete({ where: { id: existing.id } });
  }
  if (existingAdmin) {
    await prisma.user.delete({ where: { id: existingAdmin.id } });
  }

  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  const staffHash = await bcrypt.hash(STAFF_PASSWORD, 10);

  const center = await prisma.center.create({
    data: { name: 'Demo Markaz', slug: SLUG, phone: '+998901112233', address: 'Toshkent, Chilonzor' },
  });
  const cid = center.id;

  const mainBranch = await prisma.branch.create({
    data: { centerId: cid, name: 'Asosiy filial', address: 'Chilonzor 9-kvartal', phone: '+998901112233', isMain: true },
  });
  const branch2 = await prisma.branch.create({
    data: { centerId: cid, name: 'Yunusobod filiali', address: 'Yunusobod 4-kvartal', phone: '+998907774455' },
  });

  // Xodimlar
  const admin = await prisma.user.create({
    data: { centerId: cid, branchId: mainBranch.id, fullName: 'Demo Admin', email: ADMIN_EMAIL, phone: '+998977700001', passwordHash: adminHash, role: 'ADMIN', age: 35 },
  });
  const staffDefs = [
    { key: 'manager', fullName: 'Dilshod Manager', email: 'manager@lxcrm.demo', phone: '+998977700002', role: 'MANAGER', branchId: mainBranch.id },
    { key: 'reception', fullName: 'Malika Qabulxona', email: 'reception@lxcrm.demo', phone: '+998977700003', role: 'RECEPTION', branchId: mainBranch.id },
    { key: 'marketer', fullName: 'Jasur Marketing', email: 'marketer@lxcrm.demo', phone: '+998977700004', role: 'MARKETER', branchId: branch2.id },
    { key: 'accountant', fullName: 'Nodira Buxgalter', email: 'accountant@lxcrm.demo', phone: '+998977700005', role: 'ACCOUNTANT', branchId: mainBranch.id },
    { key: 'teacher1', fullName: 'Aziz Ingliz tili', email: 'teacher1@lxcrm.demo', phone: '+998977700006', role: 'TEACHER', branchId: mainBranch.id },
    { key: 'teacher2', fullName: 'Sardor Matematika', email: 'teacher2@lxcrm.demo', phone: '+998977700007', role: 'TEACHER', branchId: branch2.id },
  ];
  const staff = {};
  for (const s of staffDefs) {
    staff[s.key] = await prisma.user.create({
      data: { centerId: cid, branchId: s.branchId, fullName: s.fullName, email: s.email, phone: s.phone, passwordHash: staffHash, role: s.role },
    });
  }

  // O'quvchilar va ota-onalar
  const studentNames = ['Ali Karimov', 'Vali Rahimov', 'Sevara Olimova', 'Dilnoza Tursunova', 'Bekzod Aliyev', 'Madina Saidova'];
  const students = [];
  for (let i = 0; i < studentNames.length; i++) {
    students.push(
      await prisma.user.create({
        data: {
          centerId: cid,
          branchId: i % 2 === 0 ? mainBranch.id : branch2.id,
          fullName: studentNames[i],
          age: 12 + i,
          phone: `+99897771${String(i + 10).padStart(4, '0')}`,
          passwordHash: staffHash,
          role: 'STUDENT',
        },
      })
    );
  }
  const parentNames = ['Karim Karimov', 'Rahim Rahimov', 'Olim Olimov'];
  const parents = [];
  for (let i = 0; i < parentNames.length; i++) {
    parents.push(
      await prisma.user.create({
        data: {
          centerId: cid,
          branchId: mainBranch.id,
          fullName: parentNames[i],
          email: `parent${i + 1}@lxcrm.demo`,
          phone: `+99897772${String(i + 10).padStart(4, '0')}`,
          passwordHash: staffHash,
          role: 'PARENT',
        },
      })
    );
    await prisma.parentStudent.create({
      data: { centerId: cid, parentId: parents[i].id, studentId: students[i].id },
    });
  }

  // Kurslar, xonalar
  const courses = [];
  for (const c of [
    { name: 'Ingliz tili (Beginner)', monthlyFee: 450000, durationMonths: 6 },
    { name: 'Matematika (5-sinf)', monthlyFee: 400000, durationMonths: 6 },
    { name: 'Dasturlash (Python)', monthlyFee: 600000, durationMonths: 4 },
  ]) {
    courses.push(await prisma.course.create({ data: { centerId: cid, branchId: mainBranch.id, description: 'Demo kurs', ...c } }));
  }
  const room1 = await prisma.room.create({ data: { centerId: cid, branchId: mainBranch.id, name: 'Xona 101', capacity: 12 } });
  const room2 = await prisma.room.create({ data: { centerId: cid, branchId: branch2.id, name: 'Xona 201', capacity: 10 } });

  // Guruhlar
  const groupA = await prisma.group.create({
    data: { centerId: cid, branchId: mainBranch.id, courseId: courses[0].id, teacherId: staff.teacher1.id, roomId: room1.id, name: 'Ingliz A1 - Ertalab', daysOfWeek: 'Du-Chor-Ju', startTime: '09:00', endTime: '10:30' },
  });
  const groupB = await prisma.group.create({
    data: { centerId: cid, branchId: mainBranch.id, courseId: courses[2].id, teacherId: staff.teacher1.id, roomId: room1.id, name: 'Python Kechki', daysOfWeek: 'Se-Pay-Shan', startTime: '18:00', endTime: '19:30' },
  });
  const groupC = await prisma.group.create({
    data: { centerId: cid, branchId: branch2.id, courseId: courses[1].id, teacherId: staff.teacher2.id, roomId: room2.id, name: 'Matematika 5-sinf', daysOfWeek: 'Se-Pay-Shan', startTime: '14:00', endTime: '15:30' },
  });

  // Guruhga o'quvchilar
  const enroll = [
    [groupA, students.slice(0, 3)],
    [groupB, students.slice(2, 5)],
    [groupC, students.slice(3, 6)],
  ];
  for (const [g, list] of enroll) {
    for (const s of list) {
      await prisma.groupStudent.create({ data: { centerId: cid, groupId: g.id, studentId: s.id } });
    }
  }

  // Darslar va davomat (oxirgi haftalar)
  const groups = [groupA, groupB, groupC];
  const statuses = ['PRESENT', 'PRESENT', 'ABSENT', 'LATE', 'PRESENT'];
  const grades = ['EXCELLENT', 'GOOD', 'GOOD', 'UNSATISFACTORY', 'EXCELLENT'];
  let lessonCount = 0;
  for (const [gi, g] of groups.entries()) {
    const members = enroll[gi][1];
    for (let w = 0; w < 6; w++) {
      const lesson = await prisma.lessonSession.create({
        data: {
          centerId: cid,
          groupId: g.id,
          lessonDate: ymd(daysAgo(w * 3 + gi)),
          topic: `${w + 1}-dars: mavzu ${w + 1}`,
          homeworkText: `${w + 1}-uy vazifasi: 10 ta mashq`,
        },
      });
      lessonCount++;
      for (const [si, s] of members.entries()) {
        const k = (si + w) % statuses.length;
        const status = statuses[k];
        await prisma.attendance.create({
          data: {
            centerId: cid,
            lessonId: lesson.id,
            studentId: s.id,
            status,
            score: status === 'ABSENT' ? null : 6 + ((si + w) % 5),
            homeworkGrade: status === 'ABSENT' ? null : grades[k],
            comment: status === 'ABSENT' ? 'Sababli emas' : null,
          },
        });
      }
    }
  }

  // To'lovlar (har bir o'quvchi uchun o'tgan oy, ba'zilariga joriy oy)
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const methods = ['CASH', 'CARD', 'PAYME', 'CLICK', 'TRANSFER'];
  let payCount = 0;
  for (const [i, s] of students.entries()) {
    const fee = courses[i % 3].monthlyFee;
    await prisma.payment.create({
      data: { centerId: cid, branchId: s.branchId, studentId: s.id, amount: fee, method: methods[i % 5], forMonth: ym(prev), paidAt: prev },
    });
    payCount++;
    if (i % 2 === 0) {
      await prisma.payment.create({
        data: { centerId: cid, branchId: s.branchId, studentId: s.id, amount: fee - 50000, discount: 50000, method: methods[(i + 1) % 5], forMonth: ym(now), paidAt: daysAgo(i) },
      });
      payCount++;
    }
  }

  // Xarajatlar
  const expenses = [
    { title: "Ingliz tili o'qituvchisi maoshi", category: 'SALARY', amount: 4000000, teacherId: staff.teacher1.id, branchId: mainBranch.id },
    { title: "Matematika o'qituvchisi maoshi", category: 'SALARY', amount: 3500000, teacherId: staff.teacher2.id, branchId: branch2.id },
    { title: 'Ofis ijarasi', category: 'RENT', amount: 3000000, branchId: mainBranch.id },
    { title: 'Instagram reklama', category: 'MARKETING', amount: 800000, branchId: branch2.id },
    { title: "Kommunal to'lovlar", category: 'OTHER', amount: 450000, branchId: mainBranch.id },
  ];
  for (const e of expenses) {
    await prisma.expense.create({ data: { centerId: cid, spentAt: daysAgo(5), ...e } });
  }

  // Lidlar
  const leads = [
    ['Ulugbek Sobirov', '+998901230001', 'Ingliz tili', 'INSTAGRAM', 'NEW'],
    ['Gulnora Hakimova', '+998901230002', 'Dasturlash', 'TELEGRAM', 'CONTACTED'],
    ['Otabek Ismoilov', '+998901230003', 'Matematika', 'PHONE', 'TRIAL'],
    ['Shahzod Nurmatov', '+998901230004', 'Ingliz tili', 'REFERRAL', 'ENROLLED'],
    ['Feruza Abdullayeva', '+998901230005', 'Dasturlash', 'OTHER', 'LOST'],
  ];
  for (const [fullName, phone, courseName, source, status] of leads) {
    await prisma.lead.create({
      data: { centerId: cid, branchId: mainBranch.id, fullName, phone, courseName, source, status, notes: 'Demo lid' },
    });
  }

  // KPI (joriy oy)
  const month = ym(now);
  for (const [key, score, bonus] of [['manager', 88, 500000], ['reception', 76, 200000], ['marketer', 91, 700000], ['teacher1', 84, 300000], ['teacher2', 79, 250000]]) {
    await prisma.kpiRecord.create({
      data: { centerId: cid, userId: staff[key].id, createdById: admin.id, month, score, bonusAmount: bonus, targetNote: 'Oylik reja', comment: 'Demo baho' },
    });
  }

  // Direktor buyruqlari
  const order1 = await prisma.directorOrder.create({
    data: { centerId: cid, createdById: admin.id, title: "Haftalik yig'ilish", body: "Juma kuni soat 17:00 da barcha xodimlar yig'iladi.", targetRole: null },
  });
  await prisma.directorOrder.create({
    data: { centerId: cid, createdById: admin.id, title: 'Sinov darsi tartibi', body: "Yangi lidlarga 48 soat ichida javob bering.", targetRole: 'RECEPTION' },
  });
  await prisma.orderAck.create({ data: { centerId: cid, orderId: order1.id, userId: staff.manager.id } });

  // Chat va topshiriqlar
  await prisma.chatMessage.create({ data: { centerId: cid, senderId: admin.id, body: 'Xush kelibsiz, demo markaz!' } });
  await prisma.chatMessage.create({ data: { centerId: cid, senderId: staff.manager.id, recipientId: admin.id, body: 'Bugungi hisobot tayyor.' } });

  const hw = await prisma.assignment.create({
    data: { centerId: cid, groupId: groupA.id, teacherId: staff.teacher1.id, type: 'HOMEWORK', title: '1-uy vazifa', description: "Present Simple bo'yicha 10 ta gap yozing", dueDate: ymd(daysAgo(-7)) },
  });
  await prisma.assignmentSubmission.create({
    data: { centerId: cid, assignmentId: hw.id, studentId: students[0].id, answerText: 'I go to school every day.', score: 9, homeworkGrade: 'EXCELLENT', teacherComment: 'Yaxshi!', gradedAt: new Date() },
  });
  const quiz = await prisma.assignment.create({
    data: { centerId: cid, groupId: groupC.id, teacherId: staff.teacher2.id, type: 'QUIZ', title: "Kasrlar bo'yicha test", description: '3 ta savol', dueDate: ymd(daysAgo(-3)), timeLimitMin: 10 },
  });
  const quizQs = [
    ['1/2 + 1/4 = ?', '3/4', '2/6', '1/6', '2/4', 'A'],
    ['2 x 3/5 = ?', '6/5', '5/6', '6/10', '2/15', 'A'],
    ["3/4 ni o'nlik kasrga aylantiring", '0.75', '0.34', '0.43', '7.5', 'A'],
  ];
  for (const [i, [q, a, b, c, d, correct]] of quizQs.entries()) {
    await prisma.quizQuestion.create({
      data: { centerId: cid, assignmentId: quiz.id, orderIndex: i, questionText: q, optionA: a, optionB: b, optionC: c, optionD: d, correctOption: correct },
    });
  }
  await prisma.assignmentSubmission.create({
    data: { centerId: cid, assignmentId: quiz.id, studentId: students[3].id, quizAnswersJson: JSON.stringify(['A', 'A', 'B']), quizCorrectCount: 2, quizTotalCount: 3, score: 7, gradedAt: new Date() },
  });

  console.log('Demo markaz tayyor:');
  console.log(`  Markaz: Demo Markaz (slug: ${SLUG})`);
  console.log(`  Filiallar: 2, Kurslar: 3, Guruhlar: 3, O'quvchilar: ${students.length}, Ota-onalar: ${parents.length}`);
  console.log(`  Darslar: ${lessonCount}, To'lovlar: ${payCount}, Xarajatlar: ${expenses.length}, Lidlar: ${leads.length}`);
  console.log('');
  console.log("Kirish ma'lumotlari:");
  console.log(`  ADMIN:  ${ADMIN_EMAIL}  /  ${ADMIN_PASSWORD}`);
  console.log(`  Boshqa rollar (manager@, reception@, marketer@, accountant@, teacher1@, teacher2@, parent1@ ... @lxcrm.demo): parol ${STAFF_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
