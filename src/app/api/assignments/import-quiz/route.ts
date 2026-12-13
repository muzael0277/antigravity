import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { parseExcelRows, pickCol } from '@/lib/excel';

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'assignments:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Excel fayl tanlang' }, { status: 400 });
    }
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Fayl hajmi 5 MB dan oshmasligi kerak' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const rows = await parseExcelRows(buffer);

    const questions = rows
      .map((row) => {
        const questionText = pickCol(row, ['savol', 'question']);
        const optionA = pickCol(row, ['a', 'variant a']);
        const optionB = pickCol(row, ['b', 'variant b']);
        const optionC = pickCol(row, ['c', 'variant c']) || '-';
        const optionD = pickCol(row, ['d', 'variant d']) || '-';
        const rawAns = pickCol(row, ["to'g'ri javob", 'togri javob', 'javob', 'correct']).toUpperCase();
        // To'g'ri javob yo'q bo'lsa bo'sh qoldiriladi: foydalanuvchi o'zi tanlashi kerak
        const correctOption = ['A', 'B', 'C', 'D'].includes(rawAns) ? rawAns : '';
        return { questionText, optionA, optionB, optionC, optionD, correctOption };
      })
      .filter((q) => q.questionText && q.optionA && q.optionB);

    if (questions.length === 0) {
      return NextResponse.json(
        { error: "Excel faylda to'g'ri formatdagi savollar topilmadi" },
        { status: 400 }
      );
    }

    return NextResponse.json({ questions });
  } catch (error) {
    console.error('Import quiz error:', error);
    return NextResponse.json(
      { error: "Test savollarini o'qishda xatolik" },
      { status: 500 }
    );
  }
}
