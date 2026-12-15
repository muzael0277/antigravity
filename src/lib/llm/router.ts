import { ADAPTERS, geminiImage } from './providers.ts';
import {
  AiUnavailableError,
  ProviderError,
  type ChatRequest,
  type ChatResult,
  type Complexity,
  type Credential,
  type ProviderAdapter,
  type ProviderId,
  type Purpose,
  type ToolCall,
  type Turn,
} from './types.ts';

/**
 * Marshrutlash: maqsad (purpose) va murakkablikka qarab provayderlar tartibi.
 * Provayder xato bersa (kalit noto'g'ri, limit, tarmoq, timeout), keyingisiga o'tadi.
 * Kalit yo'q provayder o'tkazib yuboriladi.
 *
 * Yangi maqsad qo'shish: Purpose ga nom, ROUTES ga qator. Yangi provayder: providers.ts ADAPTERS.
 */
export const ROUTES: Record<Purpose, Record<Complexity, ProviderId[]>> = {
  // Oddiy savol: Gemini birinchi. Murakkab: kuchliroq modellar birinchi.
  chat: {
    simple: ['gemini', 'deepseek', 'openai', 'anthropic'],
    complex: ['anthropic', 'openai', 'deepseek', 'gemini'],
  },
  content: {
    simple: ['gemini', 'deepseek', 'openai', 'anthropic'],
    complex: ['anthropic', 'openai', 'deepseek', 'gemini'],
  },
  // Funksiya chaqiruvi bor: anthropic adapterida hozircha yo'q, shuning uchun u kiritilmaydi
  agent: {
    simple: ['gemini', 'deepseek', 'openai'],
    complex: ['gemini', 'deepseek', 'openai'],
  },
  // Rasm: hozircha faqat Gemini
  image: {
    simple: ['gemini'],
    complex: ['gemini'],
  },
};

type Env = Record<string, string | undefined>;

export interface RouterOptions {
  adapters?: ProviderAdapter[];
  /** Env har chaqiruvda o'qiladi (testda almashtirish uchun) */
  env?: () => Env;
  onError?: (provider: ProviderId, label: string, status: number | null, message: string) => void;
}

export interface Router {
  plan(req: ChatRequest): { adapter: ProviderAdapter; cred: Credential }[];
  chat(req: ChatRequest): Promise<ChatResult>;
  runWithTools(
    req: ChatRequest,
    run: (call: ToolCall) => Promise<Record<string, unknown>>,
    maxRounds?: number
  ): Promise<ChatResult>;
}

export function createRouter(opts: RouterOptions = {}): Router {
  const adapters = opts.adapters ?? ADAPTERS;
  const env = opts.env ?? (() => process.env as Env);
  const byId = new Map(adapters.map((a) => [a.id, a]));

  function plan(req: ChatRequest) {
    const order = ROUTES[req.purpose][req.complexity ?? 'simple'];
    const needsTools = !!req.tools?.length || req.turns.some((t) => t.role === 'tool');
    const out: { adapter: ProviderAdapter; cred: Credential }[] = [];
    for (const id of order) {
      const adapter = byId.get(id);
      if (!adapter) continue;
      if (needsTools && !adapter.supportsTools) continue;
      for (const cred of adapter.credentials(env())) out.push({ adapter, cred });
    }
    return out;
  }

  async function chat(req: ChatRequest): Promise<ChatResult> {
    const tried: string[] = [];
    for (const { adapter, cred } of plan(req)) {
      try {
        const result = await adapter.chat(req, cred);
        // Bo'sh javob ham xato: keyingi provayderga o'tiladi, foydalanuvchiga bo'sh javob chiqmaydi
        if (!result.text && result.toolCalls.length === 0) {
          throw new ProviderError(adapter.id, null, `${adapter.id}: bo'sh javob`);
        }
        return result;
      } catch (error) {
        const status = (error as { status?: number | null }).status ?? null;
        const message = error instanceof Error ? error.message : "Noma'lum xato";
        opts.onError?.(adapter.id, cred.label, status, message);
        tried.push(`${cred.label}${status ? `(${status})` : ''}`);
      }
    }
    throw new AiUnavailableError(tried);
  }

  /** Funksiya chaqiruvi sikli: model so'rasa, funksiya ishlaydi, natija modelga qaytadi */
  async function runWithTools(
    req: ChatRequest,
    run: (call: ToolCall) => Promise<Record<string, unknown>>,
    maxRounds = 4
  ): Promise<ChatResult> {
    const turns: Turn[] = [...req.turns];
    for (let round = 0; round <= maxRounds; round++) {
      const result = await chat({ ...req, turns });
      if (result.toolCalls.length === 0) return result;
      turns.push({ role: 'assistant', text: result.text, toolCalls: result.toolCalls });
      for (const call of result.toolCalls) {
        const output = await run(call).catch(() => ({ error: "Ma'lumotni olishda xatolik" }));
        turns.push({ role: 'tool', toolCallId: call.id, name: call.name, result: output });
      }
    }
    throw new AiUnavailableError(['tool-loop']);
  }

  return { plan, chat, runWithTools };
}

/** Standart router: muhit o'zgaruvchilaridan (process.env) o'qiydi, xatolarni logga yozadi (kalit ko'rinmaydi) */
export const llm = createRouter({
  onError: (provider, label, status, message) => {
    console.warn(`AI provider failed: ${provider} via ${label}${status ? ` (${status})` : ''} — ${message}`);
  },
});

/** Rasm yaratish: faqat Gemini, kalitlar bo'yicha navbat bilan */
export async function generateImage(prompt: string): Promise<{ mimeType: string; data: Buffer }> {
  const env = process.env as Env;
  const gemini = ADAPTERS.find((a) => a.id === 'gemini');
  const tried: string[] = [];
  for (const cred of gemini?.credentials(env) ?? []) {
    const imageCred = { ...cred, model: (env.IMAGE_MODEL || '').trim() || 'gemini-2.5-flash-image' };
    try {
      return await geminiImage(prompt, imageCred);
    } catch (error) {
      const status = (error as { status?: number | null }).status ?? null;
      tried.push(`${cred.label}${status ? `(${status})` : ''}`);
    }
  }
  throw new AiUnavailableError(tried);
}
