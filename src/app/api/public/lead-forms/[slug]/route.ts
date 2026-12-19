import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { normalizeUzPhone } from '@/lib/phone';
import { DEFAULT_FORM_CONFIG, isValidSlug, parseFormConfig, parseSubmission } from '@/lib/lead-core';
import { createLeadCore } from '@/lib/lead-service';

/** Ommaviy forma (kirish talab qilinmaydi). Faqat forma sozlamasi qaytadi: boshqa lidlar yoki markaz ma'lumoti hech qachon. */
async function loadForm(slug: string) {
  if (!isValidSlug(slug)) return null;
  const form = await prisma.leadForm.findUnique({ where: { slug } });
  if (!form || !form.isActive) return null;
  const parsed = parseFormConfig(form.config);
  return { form, cfg: parsed.ok ? parsed.data : DEFAULT_FORM_CONFIG };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const f = await loadForm((await params).slug);
  if (!f) return NextResponse.json({ error: 'Forma topilmadi' }, { status: 404 });
  const { form, cfg } = f;
  const [courses, branches, center] = await Promise.all([
    cfg.standard.course !== 'off'
      ? prisma.course.findMany({ where: { centerId: form.centerId }, select: { name: true }, orderBy: { name: 'asc' }, take: 100 })
      : [],
    cfg.standard.branch !== 'off'
      ? prisma.branch.findMany({ where: { centerId: form.centerId }, select: { name: true }, orderBy: { name: 'asc' }, take: 50 })
      : [],
    prisma.center.findUnique({ where: { id: form.centerId }, select: { name: true } }),
  ]);
  return NextResponse.json({
    centerName: center?.name ?? '',
    title: form.title || form.name,
    description: form.description,
    config: cfg,
    courses: [...new Set(courses.map((c) => c.name))],
    branches: branches.map((b) => b.name),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const slug = (await params).slug;
    const rl = await checkRateLimit(`lead-form:${slug}:${clientIp(req)}`, 8, 10 * 60_000);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);
    const f = await loadForm(slug);
    if (!f) return NextResponse.json({ error: 'Forma topilmadi' }, { status: 404 });
    const { form, cfg } = f;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
    const thanks = { ok: true, message: form.thanksText || "Rahmat! So'rovingiz qabul qilindi, tez orada bog'lanamiz." };
    // Bot tuzog'i: ko'rinmas maydon to'ldirilgan bo'lsa, hech narsa saqlanmaydi, lekin bot muvaffaqiyat javobini oladi
    if (typeof body.website === 'string' && body.website.trim()) return NextResponse.json(thanks);

    const sub = parseSubmission(body as Record<string, unknown>, cfg);
    if (!sub.ok) return NextResponse.json({ error: sub.error }, { status: 400 });
    const phone = normalizeUzPhone(sub.data.phone);
    if (!phone.ok) return NextResponse.json({ error: phone.error }, { status: 400 });

    let branchId = form.branchId;
    if (sub.data.branchName) {
      const b = await prisma.branch.findFirst({ where: { centerId: form.centerId, name: { equals: sub.data.branchName, mode: 'insensitive' } }, select: { id: true } });
      if (b) branchId = b.id;
    }
    const res = await createLeadCore({
      centerId: form.centerId,
      branchId,
      fullName: sub.data.fullName,
      phone: phone.value,
      courseName: sub.data.courseName,
      notes: sub.data.notes,
      sourceId: form.sourceId,
      legacySource: 'OTHER',
      preferredTime: sub.data.preferredTime,
      customFields: sub.data.customFields,
      utm: sub.data.utm,
      formId: form.id,
      channel: `forma: ${form.name}`,
    });
    if (res.created) await prisma.leadForm.update({ where: { id: form.id }, data: { submissions: { increment: 1 } } });
    // Takror bo'lsa ham bir xil javob: telefon raqam mavjudligi oshkor qilinmaydi
    return NextResponse.json(thanks);
  } catch (e) {
    console.error('Public lead form error:', e);
    return NextResponse.json({ error: 'Yuborishda xatolik. Keyinroq urinib ko\'ring.' }, { status: 500 });
  }
}
