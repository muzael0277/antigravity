/**
 * AI agent javob beradimi, yo'qmi: barcha kanallar uchun bitta qaror (sof funksiyalar).
 * Testlari `agent-gate.test.ts` da.
 */

export type ChatMode = 'DEFAULT' | 'ON' | 'OFF';

export interface GateInput {
  /** Bosh admin hamma kanalni to'xtatgan */
  centerPaused: boolean;
  /** Shu kanal (masalan, shaxsiy chatlar) markazda yoqilgan */
  channelEnabled: boolean;
  /** Tarif shu kanalga ruxsat beradi */
  planAllows: boolean;
  /** Chat bo'yicha sozlama (bo'lmasa DEFAULT) */
  chatMode: ChatMode;
  /** Chat vaqtincha pauzada (masalan, egasi o'zi yozgani uchun) */
  pausedUntil: Date | null;
  /** DEFAULT holatdagi chatlarga javob beriladimi (masalan, Business: faqat tanlanganlar → false) */
  defaultOn: boolean;
  now?: Date;
}

export type GateReason =
  | 'CENTER_PAUSED'
  | 'CHANNEL_OFF'
  | 'PLAN'
  | 'CHAT_OFF'
  | 'CHAT_PAUSED'
  | 'NOT_SELECTED'
  | 'OK';

export function decideAgent(input: GateInput): { reply: boolean; reason: GateReason } {
  const now = input.now ?? new Date();
  if (input.centerPaused) return { reply: false, reason: 'CENTER_PAUSED' };
  if (!input.channelEnabled) return { reply: false, reason: 'CHANNEL_OFF' };
  if (!input.planAllows) return { reply: false, reason: 'PLAN' };
  if (input.chatMode === 'OFF') return { reply: false, reason: 'CHAT_OFF' };
  if (input.pausedUntil && input.pausedUntil > now) return { reply: false, reason: 'CHAT_PAUSED' };
  if (input.chatMode === 'DEFAULT' && !input.defaultOn) return { reply: false, reason: 'NOT_SELECTED' };
  return { reply: true, reason: 'OK' };
}

export function isChatMode(value: unknown): value is ChatMode {
  return value === 'DEFAULT' || value === 'ON' || value === 'OFF';
}

export type GroupMode = 'OFF' | 'MENTION' | 'ALL';

export function isGroupMode(value: unknown): value is GroupMode {
  return value === 'OFF' || value === 'MENTION' || value === 'ALL';
}

/**
 * Guruhda botga murojaat qilinganmi: MENTION rejimida faqat @bot deb yozilsa yoki
 * botning xabariga javob berilsa; ALL rejimida har bir matnli xabar.
 */
export function groupAddressed(
  mode: GroupMode,
  text: string,
  botUsername: string,
  replyToBot: boolean
): boolean {
  if (mode === 'OFF' || !text.trim() || text.trim().startsWith('/')) return false;
  if (mode === 'ALL') return true;
  const mention = `@${botUsername.toLowerCase()}`;
  return replyToBot || text.toLowerCase().includes(mention);
}

/** Guruh xabaridan @bot murojaatini olib tashlash */
export function stripMention(text: string, botUsername: string): string {
  const re = new RegExp(`@${botUsername.replace(/[^A-Za-z0-9_]/g, '')}\\b`, 'gi');
  return text.replace(re, '').replace(/\s{2,}/g, ' ').trim();
}

/** Egasi o'zi yozgandan keyin pauza tugash vaqti (0 = pauza yo'q) */
export function ownerPauseUntil(minutes: number, now: Date = new Date()): Date | null {
  const m = Math.max(0, Math.min(24 * 60, Math.floor(minutes)));
  return m === 0 ? null : new Date(now.getTime() + m * 60_000);
}
