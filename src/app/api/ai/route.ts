import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { buildCenterAiContext, type ProposedAiAction } from '@/lib/ai';

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'ai:use')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const message = String(body.message || '').trim();
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    if (!message) {
      return NextResponse.json({ error: 'Savol yozing' }, { status: 400 });
    }

    const ctx = await buildCenterAiContext({
      id: user.id,
      fullName: user.fullName,
      role: user.role,
      centerId: user.centerId,
      centerName: user.center?.name || 'LXCRM',
    });

    const apiKey = process.env.LXCRM_GEMINI_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        reply: `Hozircha Gemini API kaliti ulanmagan, shuning uchun ichki tahlil rejimida javob beryapman:\n\n${ctx.contextText}`,
        proposedAction: null,
        groups: ctx.groups,
      });
    }

    const systemInstruction = `Sen LXCRM o'quv markazlari platformasining aqlli AI yordamchisisiz.
Doim o'zbek tilida, aniq, lo'nda va foydali javob ber.
Faqat quyidagi real markaz ma'lumotlariga tayanib javob ber (raqamlarni o'ylab topma):
---
${ctx.contextText}
---

Foydalanuvchi ruxsatlari:
- Onlayn test yarata oladimi: ${ctx.canCreateQuiz ? 'HA' : "YO'Q"}
- Direktor buyrug'i yarata oladimi: ${ctx.canCreateOrder ? 'HA' : "YO'Q"}

Agar foydalanuvchi test/savollar tuzishni so'rasa (va ruxsati HA bo'lsa), javobingda "proposedAction" ni quyidagicha to'ldir:
{
  "type": "CREATE_QUIZ",
  "title": "Test sarlavhasi",
  "description": "Qisqa ko'rsatma",
  "groupId": "${ctx.groups[0]?.id || ''}",
  "timeLimitMin": 15,
  "questions": [
    { "questionText": "...", "optionA": "...", "optionB": "...", "optionC": "...", "optionD": "...", "correctOption": "A" }
  ]
}

Agar foydalanuvchi direktor buyrug'i yozishni so'rasa (va ruxsati HA bo'lsa), "proposedAction" ni quyidagicha to'ldir:
{
  "type": "CREATE_ORDER",
  "title": "Buyruq sarlavhasi",
  "body": "Rasmiy buyruq matni..."
}

Aks holda "proposedAction": null bo'lsin.
Faqat sof JSON formatida javob qaytar:
{
  "reply": "foydalanuvchiga chiroyli o'zbekcha javob",
  "proposedAction": null
}`;

    const contents = [
      ...history.map((h: { role?: string; text?: string }) => ({
        role: h.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(h.text || '') }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const payloadBody = JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    });

    const headers = {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    };

    let res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      { method: 'POST', headers, body: payloadBody }
    );

    // Agar kalit Vertex AI Express (AQ.*) bo'lsa, aiplatform.googleapis.com ga ?key= bilan yuboramiz
    if (res.status === 400) {
      res = await fetch(
        `https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadBody,
        }
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Gemini API error:', res.status, errText);
      return NextResponse.json({
        reply: `AI serveri bilan bog'lanishda xatolik (${res.status}). Joriy markaz ma'lumotlari:\n\n${ctx.contextText}`,
        proposedAction: null,
        groups: ctx.groups,
      });
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    let parsed: { reply?: string; proposedAction?: ProposedAiAction | null } = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { reply: rawText, proposedAction: null };
    }

    // Ruxsatsiz action kelib qolsa tozalash
    let proposedAction = parsed.proposedAction || null;
    if (proposedAction?.type === 'CREATE_QUIZ' && !ctx.canCreateQuiz) {
      proposedAction = null;
    }
    if (proposedAction?.type === 'CREATE_ORDER' && !ctx.canCreateOrder) {
      proposedAction = null;
    }

    return NextResponse.json({
      reply: parsed.reply || "Javob tayyorlandi.",
      proposedAction,
      groups: ctx.groups,
    });
  } catch (error) {
    console.error('AI route error:', error);
    return NextResponse.json(
      { error: 'AI yordamchida xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
