import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Ijtimoiy tarmoq integratsiyalarining DB'siz (sof) qismi.
 * Bu yerda faqat hisoblash bor, shuning uchun testlar oson yoziladi.
 */

export const SOCIAL_CHANNELS = ['INSTAGRAM', 'FACEBOOK', 'WHATSAPP'] as const;
export type SocialChannelKey = (typeof SOCIAL_CHANNELS)[number];

export const CHANNEL_LABELS: Record<SocialChannelKey, string> = {
  INSTAGRAM: 'Instagram Direct',
  FACEBOOK: 'Facebook Messenger',
  WHATSAPP: 'WhatsApp Business',
};

export function isSocialChannel(value: unknown): value is SocialChannelKey {
  return typeof value === 'string' && (SOCIAL_CHANNELS as readonly string[]).includes(value);
}

/** Webhook tekshiruvi uchun tasodifiy token */
export function newVerifyToken(): string {
  return randomBytes(16).toString('hex');
}

/** Maxfiy qiymatni ko'rsatish uchun niqoblash: "EAAG••••ab12" */
export function maskSecret(value: string): string {
  if (value.length <= 10) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

/**
 * Meta (Facebook/Instagram/WhatsApp) webhook imzosini tekshiradi.
 * Sarlavha: X-Hub-Signature-256: sha256=<hex(HMAC_SHA256(appSecret, body))>
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith('sha256=') || !appSecret) return false;
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface InboundMessage {
  channel: SocialChannelKey;
  /** Webhook yuborgan sahifa / hisob / WhatsApp raqam ID si */
  externalId: string;
  /** Mijozning ID si (Instagram/Facebook PSID yoki WhatsApp telefon) */
  contactId: string;
  /** Xabar ID si (takroriy yuborishlarni aniqlash uchun) */
  messageId: string | null;
  /** Matnli xabar bo'lmasa null */
  text: string | null;
  /** Bizning o'zimiz yuborgan xabar aks-sadosi: javob berilmaydi */
  isEcho: boolean;
}

interface MetaMessagingEvent {
  sender?: { id?: string };
  message?: { mid?: string; text?: string; is_echo?: boolean };
}

/**
 * Webhook JSON'ini kirish xabarlar ro'yxatiga aylantiradi.
 * object: "instagram" | "page" (Facebook) | "whatsapp_business_account"
 */
export function parseInbound(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  if (!payload || typeof payload !== 'object') return out;
  const p = payload as { object?: unknown; entry?: unknown };
  const entries = Array.isArray(p.entry) ? (p.entry as Record<string, unknown>[]) : [];

  if (p.object === 'instagram' || p.object === 'page') {
    const channel: SocialChannelKey = p.object === 'instagram' ? 'INSTAGRAM' : 'FACEBOOK';
    for (const e of entries) {
      const externalId = String(e.id ?? '');
      const events = Array.isArray(e.messaging) ? (e.messaging as MetaMessagingEvent[]) : [];
      for (const ev of events) {
        const contactId = String(ev.sender?.id ?? '');
        if (!externalId || !contactId || !ev.message) continue;
        out.push({
          channel,
          externalId,
          contactId,
          messageId: ev.message.mid ? String(ev.message.mid) : null,
          text: typeof ev.message.text === 'string' ? ev.message.text : null,
          isEcho: ev.message.is_echo === true,
        });
      }
    }
    return out;
  }

  if (p.object === 'whatsapp_business_account') {
    for (const e of entries) {
      const changes = Array.isArray(e.changes) ? (e.changes as Record<string, unknown>[]) : [];
      for (const c of changes) {
        if (c.field !== 'messages' || !c.value || typeof c.value !== 'object') continue;
        const v = c.value as {
          metadata?: { phone_number_id?: unknown };
          messages?: { id?: unknown; from?: unknown; type?: unknown; text?: { body?: unknown } }[];
        };
        const externalId = String(v.metadata?.phone_number_id ?? '');
        for (const m of v.messages ?? []) {
          const contactId = String(m.from ?? '');
          if (!externalId || !contactId) continue;
          out.push({
            channel: 'WHATSAPP',
            externalId,
            contactId,
            messageId: m.id ? String(m.id) : null,
            text: m.type === 'text' && typeof m.text?.body === 'string' ? m.text.body : null,
            isEcho: false,
          });
        }
      }
    }
  }
  return out;
}

/** Meta xabar uzunligi cheklovi (Messenger/Instagram 1000 belgi) */
export function clampReply(text: string, max = 1000): string {
  const t = text.trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…';
}
