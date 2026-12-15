import type { Feature } from '@/lib/plans';

/**
 * AI agent ulanadigan barcha kanallar ro'yxati. Yangi kanal (masalan, AI qo'ng'iroq markazi)
 * qo'shilganda shu yerga yoziladi va `src/lib/agent-gate.ts` dagi umumiy qaror funksiyasidan
 * foydalanadi: global pauza, tarif, chat bo'yicha yoqish/o'chirish va pauza hamma kanalda bir xil.
 *
 * Yangi kanal uchun kerak bo'ladiganlar:
 *  1. `AGENT_SOURCES` ga kalit va ma'lumot qo'shish (status: 'planned' → 'ready').
 *  2. Kiruvchi xabar/qo'ng'iroq uchun webhook (`src/app/api/...`), imzo yoki maxfiy kalit tekshiruvi bilan.
 *  3. `ChannelAdapter` ni amalga oshirish: javob yuborish (matn yoki ovoz).
 *  4. Har bir kiruvchi xabarda `agentGate()` (`src/lib/agent-runtime.ts`) chaqirish: u `AgentChat` ga yozadi va `decideAgent()` bilan qaror qiladi.
 */

export const AGENT_SOURCES = {
  TG_BOT: {
    label: 'Telegram bot (shaxsiy yozishma)',
    kind: 'chat',
    status: 'ready',
    feature: 'aiAgent',
    defaultOn: true,
  },
  TG_GROUP: {
    label: 'Telegram guruhlar',
    kind: 'chat',
    status: 'ready',
    feature: 'aiAllChats',
    defaultOn: true,
  },
  TG_BUSINESS: {
    label: 'Shaxsiy Telegram (Business)',
    kind: 'chat',
    status: 'ready',
    feature: 'aiAllChats',
    defaultOn: false,
  },
  INSTAGRAM: {
    label: 'Instagram Direct',
    kind: 'chat',
    status: 'ready',
    feature: 'aiAgent',
    defaultOn: true,
  },
  FACEBOOK: {
    label: 'Facebook Messenger',
    kind: 'chat',
    status: 'ready',
    feature: 'aiAgent',
    defaultOn: true,
  },
  VOICE: {
    label: "AI qo'ng'iroq markazi",
    kind: 'voice',
    status: 'planned',
    feature: 'voiceAgent',
    defaultOn: false,
  },
} as const satisfies Record<
  string,
  { label: string; kind: 'chat' | 'voice'; status: 'ready' | 'planned'; feature: Feature; defaultOn: boolean }
>;

export type AgentSource = keyof typeof AGENT_SOURCES;

export function isAgentSource(value: unknown): value is AgentSource {
  return typeof value === 'string' && value in AGENT_SOURCES;
}

/** Kanal adapteri: har bir kanal o'z yuborish usulini beradi */
export interface ChannelAdapter {
  source: AgentSource;
  /** Matnli javob yuborish (chat kanallari) */
  sendText?(chatId: string, text: string): Promise<{ ok: boolean; error?: string }>;
}

/**
 * Ovozli kanal (AI qo'ng'iroq markazi) uchun interfeys. Hozircha amalga oshirilmagan:
 * provayder (masalan, SIP/IP-telefoniya + nutqni matnga va matnni nutqqa aylantirish) tanlangach,
 * shu interfeys bo'yicha adapter yoziladi va `/api/voice/webhook/[centerId]` qo'shiladi.
 */
export interface VoiceCallProvider {
  name: string;
  /** Kiruvchi qo'ng'iroqni qabul qilish: provayder webhooki shu yerga keladi */
  handleIncomingCall(centerId: string, payload: unknown): Promise<void>;
  /** Chiquvchi qo'ng'iroq (masalan, qarzdorga eslatma) */
  placeCall?(centerId: string, phone: string, script: string): Promise<{ ok: boolean; callId?: string; error?: string }>;
}
