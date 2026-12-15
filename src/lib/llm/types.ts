/**
 * Ko'p provayderli AI qatlamining umumiy turlari.
 * Provayder (Gemini, DeepSeek, OpenAI, Claude) va maqsad (purpose) alohida qo'shiladi.
 */

export type ProviderId = 'gemini' | 'deepseek' | 'openai' | 'anthropic';

/**
 * Maqsad: qaysi ish uchun AI chaqirilayotgani. Yangi maqsad (video, buxgalteriya, chatbot)
 * qo'shish uchun shu yerga nom qo'shiladi va router.ts dagi jadvalga marshrut yoziladi.
 */
export type Purpose = 'chat' | 'agent' | 'content' | 'image';

/** Oddiy savol yoki murakkab tahlil: marshrutga ta'sir qiladi */
export type Complexity = 'simple' | 'complex';

/** Funksiya (tool) e'loni. parameters — JSON Schema (type: 'object', lowercase). */
export interface ToolSpec {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

/** Suhbat yozuvi. Provayderga xos formatga adapter o'zi aylantiradi. */
export type Turn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; result: Record<string, unknown> };

export interface ChatRequest {
  purpose: Purpose;
  complexity?: Complexity;
  system?: string;
  turns: Turn[];
  tools?: ToolSpec[];
  /** Javob faqat JSON bo'lishi kerak */
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatResult {
  text: string;
  toolCalls: ToolCall[];
  provider: ProviderId;
  model: string;
}

/** Bitta provayder kaliti/modeli. Bir provayderda bir nechta kalit bo'lishi mumkin (Gemini). */
export interface Credential {
  label: string;
  key: string;
  model: string;
  base: string;
}

/** Provayder xatosi. Router uni ushlab, keyingi provayderga o'tadi. */
export class ProviderError extends Error {
  readonly provider: ProviderId;
  readonly status: number | null;

  constructor(provider: ProviderId, status: number | null, message: string) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
  }
}

/** Hech bir provayder javob bermadi (kalitlar yo'q yoki hammasi xato) */
export class AiUnavailableError extends Error {
  readonly tried: string[];

  constructor(tried: string[]) {
    super(tried.length ? `AI javob bermadi: ${tried.join(', ')}` : "AI provayderi ulanmagan (kalit yo'q)");
    this.name = 'AiUnavailableError';
    this.tried = tried;
  }
}

export interface ProviderAdapter {
  id: ProviderId;
  supportsTools: boolean;
  /** Muhitdan (env) topilgan kalitlar. Kalit yo'q bo'lsa bo'sh massiv — provayder o'tkazib yuboriladi. */
  credentials(env: Record<string, string | undefined>): Credential[];
  chat(req: ChatRequest, cred: Credential): Promise<ChatResult>;
}
