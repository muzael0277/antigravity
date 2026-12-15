import {
  ProviderError,
  type ChatRequest,
  type ChatResult,
  type Credential,
  type ProviderAdapter,
  type ProviderId,
  type ToolCall,
  type Turn,
} from './types.ts';

/**
 * Provayder adapter'lari. Har biri o'z API formatiga so'rov tuzadi va javobni
 * umumiy ChatResult ko'rinishiga keltiradi. Tarmoq chaqiruvlari shu fayl ichida.
 */

type Env = Record<string, string | undefined>;
const TIMEOUT_MS = 30_000;
const JSON_HINT = '\n\nJavobni faqat sof JSON formatida ber.';

function clean(value: string | undefined): string {
  return (value ?? '').trim();
}

async function post(url: string, headers: Record<string, string>, body: unknown, provider: ProviderId) {
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (error) {
    throw new ProviderError(provider, null, error instanceof Error ? error.message : 'Tarmoq xatosi');
  }
}

async function readJson(res: Response, provider: ProviderId): Promise<Record<string, unknown>> {
  if (!res.ok) {
    throw new ProviderError(provider, res.status, `${provider} HTTP ${res.status}`);
  }
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new ProviderError(provider, res.status, `${provider}: javob JSON emas`);
  }
}

function safeArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------- Gemini

/** JSON Schema (lowercase) → Gemini schema (UPPERCASE type) */
export function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === 'type' && typeof value === 'string') out[key] = value.toUpperCase();
    else out[key] = toGeminiSchema(value);
  }
  return out;
}

type GeminiPart = {
  text?: string;
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  inlineData?: { mimeType?: string; data: string };
};
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] };

export function toGeminiContents(turns: Turn[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const turn of turns) {
    if (turn.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: turn.text }] });
    } else if (turn.role === 'assistant') {
      const parts: GeminiPart[] = [];
      if (turn.text) parts.push({ text: turn.text });
      for (const call of turn.toolCalls ?? []) parts.push({ functionCall: { name: call.name, args: call.args } });
      contents.push({ role: 'model', parts: parts.length ? parts : [{ text: '' }] });
    } else {
      // Bir nechta funksiya natijasi bitta user xabarida bo'lishi kerak
      const part: GeminiPart = { functionResponse: { name: turn.name, response: turn.result } };
      const last = contents[contents.length - 1];
      if (last && last.role === 'user' && last.parts.every((p) => p.functionResponse)) last.parts.push(part);
      else contents.push({ role: 'user', parts: [part] });
    }
  }
  return contents;
}

export function buildGeminiBody(req: ChatRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: toGeminiContents(req.turns),
    generationConfig: {
      temperature: req.temperature ?? 0.4,
      maxOutputTokens: req.maxTokens ?? 600,
      ...(req.json && !req.tools?.length ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
  if (req.tools?.length) {
    body.tools = [
      {
        functionDeclarations: req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          ...(t.parameters ? { parameters: toGeminiSchema(t.parameters) } : {}),
        })),
      },
    ];
  }
  return body;
}

export function parseGeminiResponse(data: Record<string, unknown>): { text: string; toolCalls: ToolCall[] } {
  const candidates = data.candidates as { content?: { parts?: GeminiPart[] } }[] | undefined;
  const parts = candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('').trim();
  const toolCalls: ToolCall[] = parts
    .filter((p) => p.functionCall)
    .map((p, i) => ({
      id: `gemini-${i}-${p.functionCall!.name}`,
      name: p.functionCall!.name,
      args: p.functionCall!.args ?? {},
    }));
  return { text, toolCalls };
}

/** Gemini: avval generativelanguage; AQ. (Vertex Express) kalit bo'lsa aiplatform ga o'tadi */
async function geminiRequest(cred: Credential, body: unknown, model: string): Promise<Record<string, unknown>> {
  const headers = { 'x-goog-api-key': cred.key };
  let res = await post(`${cred.base}/models/${model}:generateContent`, headers, body, 'gemini');
  if (!res.ok && [400, 401, 403].includes(res.status) && cred.key.startsWith('AQ.')) {
    res = await post(
      `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(cred.key)}`,
      {},
      body,
      'gemini'
    );
  }
  return readJson(res, 'gemini');
}

export async function geminiChat(req: ChatRequest, cred: Credential): Promise<ChatResult> {
  const data = await geminiRequest(cred, buildGeminiBody(req), cred.model);
  const { text, toolCalls } = parseGeminiResponse(data);
  if (!text && toolCalls.length === 0) throw new ProviderError('gemini', null, "gemini: bo'sh javob");
  return { text, toolCalls, provider: 'gemini', model: cred.model };
}

/** Rasm yaratish (faqat Gemini). Natija base64 → Buffer. */
export async function geminiImage(prompt: string, cred: Credential): Promise<{ mimeType: string; data: Buffer }> {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
  };
  const data = await geminiRequest(cred, body, cred.model);
  const parts = (data.candidates as { content?: { parts?: GeminiPart[] } }[] | undefined)?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData?.data)?.inlineData;
  if (!img) throw new ProviderError('gemini', null, 'gemini: rasm qaytmadi');
  return { mimeType: img.mimeType || 'image/png', data: Buffer.from(img.data, 'base64') };
}

// ------------------------------------------- OpenAI-compatible (DeepSeek, OpenAI)

type OpenAIMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

export function buildOpenAIBody(req: ChatRequest, model: string): Record<string, unknown> {
  const messages: OpenAIMessage[] = [];
  const system = req.json ? `${req.system ?? ''}${JSON_HINT}` : req.system;
  if (system) messages.push({ role: 'system', content: system });
  for (const turn of req.turns) {
    if (turn.role === 'user') {
      messages.push({ role: 'user', content: turn.text });
    } else if (turn.role === 'assistant') {
      const msg: OpenAIMessage = { role: 'assistant', content: turn.text || null };
      if (turn.toolCalls?.length) {
        msg.tool_calls = turn.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.args) },
        }));
      }
      messages.push(msg);
    } else {
      messages.push({ role: 'tool', tool_call_id: turn.toolCallId, content: JSON.stringify(turn.result) });
    }
  }
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: req.temperature ?? 0.4,
    max_tokens: req.maxTokens ?? 600,
  };
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters ?? { type: 'object', properties: {} },
      },
    }));
  } else if (req.json) {
    body.response_format = { type: 'json_object' };
  }
  return body;
}

/**
 * Javobni ajratadi. `reasoning_content` (fikrlash zanjiri) javob emas, shuning uchun o'qilmaydi:
 * faqat `content` javob hisoblanadi.
 */
export function parseOpenAIResponse(data: Record<string, unknown>): {
  text: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
} {
  const choices = data.choices as
    | {
        finish_reason?: string | null;
        message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: unknown } }[] };
      }[]
    | undefined;
  const choice = choices?.[0];
  const msg = choice?.message;
  const toolCalls: ToolCall[] = (msg?.tool_calls ?? []).map((c) => ({
    id: c.id,
    name: c.function.name,
    args: safeArgs(c.function.arguments),
  }));
  return { text: (msg?.content ?? '').trim(), toolCalls, finishReason: choice?.finish_reason ?? null };
}

async function openAiCompatChat(provider: ProviderId, req: ChatRequest, cred: Credential): Promise<ChatResult> {
  const body = buildOpenAIBody(req, cred.model);
  // DeepSeek V4 standart holatda fikrlash (thinking) rejimida ishlaydi: fikrlash max_tokens ni yeydi
  // va content bo'sh qoladi. Oddiy javob uchun fikrlashni o'chiramiz.
  if (provider === 'deepseek') body.thinking = { type: 'disabled' };
  const res = await post(`${cred.base}/chat/completions`, { Authorization: `Bearer ${cred.key}` }, body, provider);
  const data = await readJson(res, provider);
  const { text, toolCalls, finishReason } = parseOpenAIResponse(data);
  if (!text && toolCalls.length === 0) {
    const reason =
      finishReason === 'length'
        ? ' (javob max_tokens chegarasida kesildi)'
        : finishReason
          ? ` (finish_reason: ${finishReason})`
          : '';
    throw new ProviderError(provider, null, `${provider}: bo'sh javob${reason}`);
  }
  return { text, toolCalls, provider, model: cred.model };
}

// ---------------------------------------------------------------- Claude

export function buildAnthropicBody(req: ChatRequest, model: string): Record<string, unknown> {
  if (req.tools?.length || req.turns.some((t) => t.role === 'tool')) {
    throw new ProviderError('anthropic', null, "anthropic: bu adapterda funksiya chaqiruvi yo'q");
  }
  // Ketma-ket bir xil rolli xabarlarni birlashtiramiz (Claude talabi)
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const turn of req.turns) {
    if (turn.role === 'tool') continue;
    const last = messages[messages.length - 1];
    if (last && last.role === turn.role) last.content += `\n${turn.text}`;
    else messages.push({ role: turn.role, content: turn.text });
  }
  const system = req.json ? `${req.system ?? ''}${JSON_HINT}` : req.system;
  return {
    model,
    max_tokens: req.maxTokens ?? 600,
    temperature: req.temperature ?? 0.4,
    ...(system ? { system } : {}),
    messages,
  };
}

export async function anthropicChat(req: ChatRequest, cred: Credential): Promise<ChatResult> {
  const res = await post(
    `${cred.base}/v1/messages`,
    { 'x-api-key': cred.key, 'anthropic-version': '2023-06-01' },
    buildAnthropicBody(req, cred.model),
    'anthropic'
  );
  const data = await readJson(res, 'anthropic');
  const blocks = (data.content as { type: string; text?: string }[] | undefined) ?? [];
  const text = blocks
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('')
    .trim();
  if (!text) throw new ProviderError('anthropic', null, "anthropic: bo'sh javob");
  return { text, toolCalls: [], provider: 'anthropic', model: cred.model };
}

// ---------------------------------------------------------------- Registry

function one(label: string, key: string | undefined, model: string, base: string): Credential[] {
  const k = clean(key);
  return k ? [{ label, key: k, model, base }] : [];
}

/** Yangi provayder qo'shish: shu massivga adapter yozing va router jadvaliga nomini qo'shing */
export const ADAPTERS: ProviderAdapter[] = [
  {
    id: 'gemini',
    supportsTools: true,
    credentials(env: Env) {
      const model = clean(env.GEMINI_MODEL) || 'gemini-2.5-flash';
      const base = (clean(env.GEMINI_API_BASE) || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
      const keys = [
        ...one('LXCRM_GEMINI_KEY', env.LXCRM_GEMINI_KEY, model, base),
        ...one('GEMINI_API_KEY', env.GEMINI_API_KEY, model, base),
      ];
      // Bir xil kalit ikki marta urinilmasin
      return keys.filter((c, i) => keys.findIndex((o) => o.key === c.key) === i);
    },
    chat: geminiChat,
  },
  {
    id: 'deepseek',
    supportsTools: true,
    credentials(env: Env) {
      return one(
        'DEEPSEEK_API_KEY',
        env.DEEPSEEK_API_KEY,
        clean(env.DEEPSEEK_MODEL) || 'deepseek-v4-flash',
        (clean(env.DEEPSEEK_API_BASE) || 'https://api.deepseek.com').replace(/\/+$/, '')
      );
    },
    chat: (req, cred) => openAiCompatChat('deepseek', req, cred),
  },
  {
    id: 'openai',
    supportsTools: true,
    credentials(env: Env) {
      return one(
        'OPENAI_API_KEY',
        env.OPENAI_API_KEY,
        clean(env.OPENAI_MODEL) || 'gpt-4.1-mini',
        (clean(env.OPENAI_API_BASE) || 'https://api.openai.com/v1').replace(/\/+$/, '')
      );
    },
    chat: (req, cred) => openAiCompatChat('openai', req, cred),
  },
  {
    id: 'anthropic',
    supportsTools: false,
    credentials(env: Env) {
      return one(
        'ANTHROPIC_API_KEY',
        env.ANTHROPIC_API_KEY,
        clean(env.ANTHROPIC_MODEL) || 'claude-haiku-5-5',
        (clean(env.ANTHROPIC_API_BASE) || 'https://api.anthropic.com').replace(/\/+$/, '')
      );
    },
    chat: anthropicChat,
  },
];
