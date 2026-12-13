import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { kindNeedsImage, clampPostText, KIND_LABELS, type ContentKind } from '@/lib/content-core';

/**
 * AI chat: post matni va rasmini Gemini yaratadi. Natija faqat QORALAMA (DRAFT) bo'ladi.
 * Hech narsa bu yerdan ijtimoiy tarmoqqa yuborilmaydi.
 */

const TEXT_MODEL = 'gemini-2.5-flash';
const IMAGE_MODEL = 'gemini-2.5-flash-image';
const base = () => (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

type GeminiPart = { text?: string; inlineData?: { mimeType: string; data: string } };

async function callGemini(model: string, body: unknown): Promise<GeminiPart[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(`${base()}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { candidates?: { content?: { parts?: GeminiPart[] } }[] };
    return data.candidates?.[0]?.content?.parts ?? null;
  } catch {
    return null;
  }
}

/** Markaz ma'lumoti: kurslar, narxlar, faol guruhlar, so'nggi 30 kunda ochilgan guruhlar */
export async function buildContentContext(centerId: string): Promise<string> {
  const since = new Date(Date.now() - 30 * 86400000);
  const [center, courses, groups, newGroups] = await Promise.all([
    prisma.center.findUnique({ where: { id: centerId }, select: { name: true, phone: true, address: true } }),
    prisma.course.findMany({
      where: { centerId },
      take: 20,
      select: { name: true, monthlyFee: true, durationMonths: true, description: true },
    }),
    prisma.group.findMany({
      where: { centerId, isActive: true },
      take: 20,
      select: { name: true, daysOfWeek: true, startTime: true, course: { select: { name: true } } },
    }),
    prisma.group.findMany({
      where: { centerId, createdAt: { gte: since } },
      take: 10,
      select: { name: true, course: { select: { name: true } } },
    }),
  ]);
  const lines = [
    `Markaz: ${center?.name ?? ''}. Telefon: ${center?.phone ?? '—'}. Manzil: ${center?.address ?? '—'}.`,
    'Kurslar:',
    ...courses.map(
      (c) => `- ${c.name}: oyiga ${c.monthlyFee.toLocaleString('ru-RU')} so'm, ${c.durationMonths} oy${c.description ? `. ${c.description}` : ''}`
    ),
    'Faol guruhlar:',
    ...groups.map((g) => `- ${g.course.name} (${g.name}): ${g.daysOfWeek}, ${g.startTime}`),
  ];
  if (newGroups.length) {
    lines.push("Yangi ochilgan guruhlar (so'nggi 30 kun):", ...newGroups.map((g) => `- ${g.course.name} (${g.name})`));
  }
  return lines.join('\n');
}

const KIND_INSTRUCTIONS: Record<ContentKind, string> = {
  TELEGRAM:
    "Telegram kanal posti: 3-6 qisqa gap, bir-ikki emoji. Oxirida aloqa telefoni. Markdown yoki HTML ishlatma, oddiy matn.",
  INSTAGRAM_POST:
    'Instagram post captioni: 3-5 gap, samimiy va jozibali. Oxirida 5-8 ta tegishli hashtag.',
  INSTAGRAM_STORY: "Instagram story matni: 1-2 qisqa jumla va chaqiriq (masalan, \"Batafsil: direct\").",
};

/** Post matni. Ma'lumot bo'lmasa, o'ylab topmaslik kerak (prompt'da). */
export async function generateText(kind: ContentKind, brief: string, context: string): Promise<string | null> {
  const parts = await callGemini(TEXT_MODEL, {
    systemInstruction: {
      parts: [
        {
          text:
            "Sen o'quv markazining marketing yordamchisisan. Faqat quyidagi markaz ma'lumotiga tayan. " +
            "Narx, sana, o'qituvchi yoki boshqa faktni o'ylab topma. Ma'lumot yetarli bo'lmasa, umumiy " +
            "va ishonchli gap yoz. Javobda faqat post matni bo'lsin, izoh yozma. Matn o'zbek tilida bo'lsin.\n\n" +
            `MARKAZ MA'LUMOTI:\n${context}`,
        },
      ],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: `Kanal: ${KIND_LABELS[kind]}. ${KIND_INSTRUCTIONS[kind]}\nVazifa: ${brief}` }],
      },
    ],
    generationConfig: { maxOutputTokens: 600, temperature: 0.7 },
  });
  const text = parts?.map((p) => p.text ?? '').join('').trim();
  return text ? clampPostText(kind, text) : null;
}

/** Rasm (Gemini image). Muvaffaqiyatsiz bo'lsa null: post matn bilan qoladi. */
export async function generateImage(
  kind: ContentKind,
  brief: string
): Promise<{ mimeType: string; data: Buffer } | null> {
  const aspect = kind === 'INSTAGRAM_STORY' ? 'vertical 9:16' : 'square or 4:5 portrait';
  const parts = await callGemini(IMAGE_MODEL, {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text:
              `Create a clean, modern, bright marketing image for an education center social media post, ${aspect}. ` +
              `Do not render any text, prices or logos in the image. Theme: ${brief}`,
          },
        ],
      },
    ],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
  });
  const img = parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!img) return null;
  return { mimeType: img.mimeType || 'image/png', data: Buffer.from(img.data, 'base64') };
}

/** Yangi qoralama: matn + (kerak bo'lsa) rasm. Natija DRAFT. */
export async function createDraft(opts: {
  centerId: string;
  userId: string;
  kind: ContentKind;
  brief: string;
  withImage: boolean;
}) {
  const context = await buildContentContext(opts.centerId);
  const text = await generateText(opts.kind, opts.brief, context);
  if (!text) return { error: 'AI matn yarata olmadi (GEMINI_API_KEY ni tekshiring yoki qayta urining)' } as const;

  let imageId: string | null = null;
  let imageNote: string | null = null;
  if (opts.withImage || kindNeedsImage(opts.kind)) {
    const img = await generateImage(opts.kind, opts.brief);
    if (img) {
      const row = await prisma.contentImage.create({
        data: {
          centerId: opts.centerId,
          mimeType: img.mimeType,
          data: new Uint8Array(img.data),
          token: randomBytes(24).toString('hex'),
        },
        select: { id: true },
      });
      imageId = row.id;
    } else {
      imageNote = 'Rasm yaratilmadi. Matnni tahrirlab, rasmni keyinroq qo\'shishingiz mumkin.';
    }
  }

  const post = await prisma.contentPost.create({
    data: {
      centerId: opts.centerId,
      createdById: opts.userId,
      kind: opts.kind,
      brief: opts.brief.slice(0, 2000),
      text,
      imageId,
      status: 'DRAFT',
    },
  });
  return { post, imageNote } as const;
}
