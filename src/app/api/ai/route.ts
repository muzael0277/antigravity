import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { buildCenterAiContext, type ProposedAiAction } from '@/lib/ai';
import { llm } from '@/lib/llm/router';
import type { Turn } from '@/lib/llm/types';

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

    // Hech bir AI provayder kaliti ulanmagan bo'lsa, ichki tahlil rejimi
    if (llm.plan({ purpose: 'chat', turns: [] }).length === 0) {
      return NextResponse.json({
        reply: `Hozircha AI kaliti ulanmagan, shuning uchun ichki tahlil rejimida javob beryapman:\n\n${ctx.contextText}`,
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

    const turns: Turn[] = [
      ...history.map((h: { role?: string; text?: string }): Turn =>
        h.role === 'model'
          ? { role: 'assistant', text: String(h.text || '') }
          : { role: 'user', text: String(h.text || '') }
      ),
      { role: 'user', text: message },
    ];

    // Router: Gemini -> DeepSeek -> OpenAI -> Claude; biri xato bersa keyingisi
    let rawText: string;
    try {
      const result = await llm.chat({
        purpose: 'chat',
        complexity: 'simple',
        system: systemInstruction,
        turns,
        json: true,
        temperature: 0.4,
        maxTokens: 800,
      });
      rawText = result.text || '{}';
    } catch (error) {
      console.error('AI chat failed:', error instanceof Error ? error.message : error);
      return NextResponse.json({
        reply: `AI serveri bilan bog'lanishda xatolik. Joriy markaz ma'lumotlari:\n\n${ctx.contextText}`,
        proposedAction: null,
        groups: ctx.groups,
      });
    }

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
