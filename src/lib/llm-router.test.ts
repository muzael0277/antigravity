import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, ROUTES } from './llm/router.ts';
import {
  ADAPTERS,
  buildAnthropicBody,
  buildGeminiBody,
  buildOpenAIBody,
  geminiChat,
  parseOpenAIResponse,
  toGeminiContents,
  toGeminiSchema,
} from './llm/providers.ts';
import {
  AiUnavailableError,
  ProviderError,
  type ChatRequest,
  type ChatResult,
  type Credential,
  type ProviderAdapter,
  type ProviderId,
} from './llm/types.ts';

/** Test uchun soxta provayder: kalit bor/yo'q va javob/xato ni boshqaradi */
function fake(
  id: ProviderId,
  opts: {
    keyed?: boolean;
    supportsTools?: boolean;
    behave?: (req: ChatRequest, cred: Credential) => Promise<ChatResult>;
  } = {}
): ProviderAdapter & { calls: number } {
  const adapter: ProviderAdapter & { calls: number } = {
    id,
    supportsTools: opts.supportsTools ?? true,
    calls: 0,
    credentials: () =>
      opts.keyed === false ? [] : [{ label: `${id.toUpperCase()}_KEY`, key: 'secret-key', model: `${id}-model`, base: `https://${id}.test` }],
    async chat(req: ChatRequest, cred: Credential) {
      adapter.calls++;
      if (opts.behave) return opts.behave(req, cred);
      return { text: `${id} javobi`, toolCalls: [], provider: id, model: cred.model };
    },
  };
  return adapter;
}

const ok = (id: ProviderId) => async () => ({ text: `${id} ok`, toolCalls: [], provider: id, model: 'm' });
const fail = (id: ProviderId, status: number) => async () => {
  throw new ProviderError(id, status, `${id} HTTP ${status}`);
};

test('ROUTES: chat simple — Gemini birinchi, keyin DeepSeek, OpenAI, Claude', () => {
  assert.deepEqual(ROUTES.chat.simple, ['gemini', 'deepseek', 'openai', 'anthropic']);
  assert.equal(ROUTES.chat.complex[0], 'anthropic');
});

test('plan: kaliti yo\'q provayderlar o\'tkazib yuboriladi', () => {
  const adapters = [fake('gemini', { keyed: false }), fake('deepseek'), fake('openai', { keyed: false }), fake('anthropic')];
  const router = createRouter({ adapters, env: () => ({}) });
  const order = router.plan({ purpose: 'chat', turns: [] }).map((p) => p.adapter.id);
  assert.deepEqual(order, ['deepseek', 'anthropic']);
});

test('chat: Gemini 401 bersa, navbatdagi DeepSeek javob beradi (avtomatik o\'tish)', async () => {
  const errors: { provider: ProviderId; status: number | null }[] = [];
  const gemini = fake('gemini', { behave: fail('gemini', 401) });
  const deepseek = fake('deepseek');
  const router = createRouter({
    adapters: [gemini, deepseek, fake('openai'), fake('anthropic')],
    env: () => ({}),
    onError: (provider, _label, status) => errors.push({ provider, status }),
  });
  const result = await router.chat({ purpose: 'chat', turns: [{ role: 'user', text: 'salom' }] });
  assert.equal(result.provider, 'deepseek');
  assert.equal(result.text, 'deepseek javobi');
  assert.deepEqual(errors, [{ provider: 'gemini', status: 401 }]);
  assert.equal(gemini.calls, 1);
});

test('chat: murakkab so\'rov avval Claude ga boradi, u xato bersa OpenAI ga o\'tadi', async () => {
  const router = createRouter({
    adapters: [fake('gemini', { behave: ok('gemini') }), fake('deepseek'), fake('openai'), fake('anthropic', { behave: fail('anthropic', 529) })],
    env: () => ({}),
  });
  const result = await router.chat({ purpose: 'chat', complexity: 'complex', turns: [{ role: 'user', text: 'tahlil' }] });
  assert.equal(result.provider, 'openai');
});

test('chat: hamma provayder xato bersa AiUnavailableError, tried ro\'yxati bilan', async () => {
  const router = createRouter({
    adapters: [
      fake('gemini', { behave: fail('gemini', 401) }),
      fake('deepseek', { behave: fail('deepseek', 402) }),
      fake('openai', { keyed: false }),
      fake('anthropic', { keyed: false }),
    ],
    env: () => ({}),
  });
  await assert.rejects(
    () => router.chat({ purpose: 'chat', turns: [{ role: 'user', text: 'x' }] }),
    (error: unknown) => error instanceof AiUnavailableError && error.tried.length === 2
  );
});

test('chat: hech qanday kalit yo\'q bo\'lsa AiUnavailableError (provayder chaqirilmaydi)', async () => {
  const adapters = [fake('gemini', { keyed: false }), fake('deepseek', { keyed: false }), fake('openai', { keyed: false }), fake('anthropic', { keyed: false })];
  const router = createRouter({ adapters, env: () => ({}) });
  await assert.rejects(() => router.chat({ purpose: 'chat', turns: [] }), AiUnavailableError);
  assert.ok(adapters.every((a) => a.calls === 0));
});

test('tools bor so\'rovda funksiya qo\'llamaydigan (Claude) provayder o\'tkazib yuboriladi', () => {
  const router = createRouter({
    adapters: [fake('gemini'), fake('deepseek'), fake('openai'), fake('anthropic', { supportsTools: false })],
    env: () => ({}),
  });
  const order = router
    .plan({ purpose: 'agent', turns: [], tools: [{ name: 't', description: 'd' }] })
    .map((p) => p.adapter.id);
  assert.deepEqual(order, ['gemini', 'deepseek', 'openai']);
});

test('runWithTools: model funksiya so\'radi, natija qaytariladi, keyin matn javobi', async () => {
  let round = 0;
  const seen: unknown[] = [];
  const router = createRouter({
    adapters: [
      fake('gemini', {
        behave: async (req) => {
          round++;
          seen.push(req.turns.at(-1));
          if (round === 1) {
            return { text: '', toolCalls: [{ id: 'c1', name: 'get_my_schedule', args: {} }], provider: 'gemini', model: 'm' };
          }
          return { text: 'Dars jadvalingiz: dushanba 10:00', toolCalls: [], provider: 'gemini', model: 'm' };
        },
      }),
      fake('deepseek'),
      fake('openai'),
      fake('anthropic', { supportsTools: false }),
    ],
    env: () => ({}),
  });
  const ran: string[] = [];
  const result = await router.runWithTools(
    { purpose: 'agent', turns: [{ role: 'user', text: 'jadvalim?' }], tools: [{ name: 'get_my_schedule', description: 'd' }] },
    async (call) => {
      ran.push(call.name);
      return { guruh: 'A1' };
    }
  );
  assert.deepEqual(ran, ['get_my_schedule']);
  assert.equal(result.text, 'Dars jadvalingiz: dushanba 10:00');
  assert.deepEqual(seen[1], { role: 'tool', toolCallId: 'c1', name: 'get_my_schedule', result: { guruh: 'A1' } });
});

test('runWithTools: cheksiz funksiya chaqiruvi maxRounds dan keyin to\'xtaydi', async () => {
  const router = createRouter({
    adapters: [
      fake('gemini', {
        behave: async () => ({ text: '', toolCalls: [{ id: 'x', name: 'loop', args: {} }], provider: 'gemini', model: 'm' }),
      }),
    ],
    env: () => ({}),
  });
  await assert.rejects(
    () =>
      router.runWithTools({ purpose: 'agent', turns: [{ role: 'user', text: 'q' }], tools: [{ name: 'loop', description: 'd' }] }, async () => ({}), 2),
    AiUnavailableError
  );
});

test('toGeminiSchema: type qiymatlari katta harf bilan, qolgan maydonlar o\'zgarmaydi', () => {
  const out = toGeminiSchema({ type: 'object', properties: { name: { type: 'string' } }, required: ['name'] });
  assert.deepEqual(out, { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] });
});

test('toGeminiContents: bir nechta funksiya natijasi bitta xabarga yig\'iladi', () => {
  const contents = toGeminiContents([
    { role: 'user', text: 'q' },
    { role: 'assistant', text: '', toolCalls: [{ id: 'a', name: 'f', args: {} }, { id: 'b', name: 'g', args: {} }] },
    { role: 'tool', toolCallId: 'a', name: 'f', result: { ok: 1 } },
    { role: 'tool', toolCallId: 'b', name: 'g', result: { ok: 2 } },
  ]);
  assert.equal(contents.length, 3);
  assert.equal(contents[2].role, 'user');
  assert.equal(contents[2].parts.length, 2);
});

test('buildGeminiBody: json rejimi va tools', () => {
  const body = buildGeminiBody({
    purpose: 'chat',
    system: 'sys',
    turns: [{ role: 'user', text: 'q' }],
    json: true,
    tools: [{ name: 'f', description: 'd', parameters: { type: 'object', properties: { x: { type: 'string' } } } }],
  }) as Record<string, unknown>;
  assert.deepEqual(body.systemInstruction, { parts: [{ text: 'sys' }] });
  // tools bo'lsa responseMimeType qo'yilmaydi (Gemini ikkalasini birga qabul qilmaydi)
  assert.equal((body.generationConfig as Record<string, unknown>).responseMimeType, undefined);
  const decl = (body.tools as { functionDeclarations: { parameters: { type: string } }[] }[])[0].functionDeclarations[0];
  assert.equal(decl.parameters.type, 'OBJECT');
});

test('parseOpenAIResponse: tool_calls va matnni ajratadi', () => {
  const parsed = parseOpenAIResponse({
    choices: [
      {
        message: {
          content: null,
          tool_calls: [{ id: 'call_1', function: { name: 'get_my_schedule', arguments: '{"x":1}' } }],
        },
      },
    ],
  });
  assert.equal(parsed.text, '');
  assert.deepEqual(parsed.toolCalls, [{ id: 'call_1', name: 'get_my_schedule', args: { x: 1 } }]);
});

test('buildOpenAIBody: json rejimida response_format, tool natijasi tool_call_id bilan', () => {
  const json = buildOpenAIBody({ purpose: 'chat', turns: [{ role: 'user', text: 'q' }], json: true }, 'deepseek-flash');
  assert.deepEqual(json.response_format, { type: 'json_object' });
  const withTool = buildOpenAIBody(
    {
      purpose: 'agent',
      turns: [
        { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'f', args: { a: 1 } }] },
        { role: 'tool', toolCallId: 'c1', name: 'f', result: { ok: true } },
      ],
    },
    'deepseek-flash'
  );
  const messages = withTool.messages as { role: string; tool_call_id?: string }[];
  assert.equal(messages[1].role, 'tool');
  assert.equal(messages[1].tool_call_id, 'c1');
});

test('buildAnthropicBody: funksiya bilan so\'rovni rad etadi, ketma-ket rollarni birlashtiradi', () => {
  assert.throws(() =>
    buildAnthropicBody({ purpose: 'agent', turns: [{ role: 'user', text: 'q' }], tools: [{ name: 'f', description: 'd' }] }, 'm')
  );
  const body = buildAnthropicBody(
    { purpose: 'content', turns: [{ role: 'user', text: 'a' }, { role: 'user', text: 'b' }], system: 's' },
    'claude-haiku-5-5'
  ) as { messages: { role: string; content: string }[]; system: string };
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].content, 'a\nb');
  assert.equal(body.system, 's');
});

test('Gemini: AQ. kalit 401 bersa aiplatform ga ?key= bilan qayta uriladi', async () => {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('aiplatform.googleapis.com')) {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'salom' }] } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{"error":"unauthenticated"}', { status: 401 });
  }) as typeof fetch;
  try {
    const result = await geminiChat(
      { purpose: 'chat', turns: [{ role: 'user', text: 'q' }] },
      { label: 'GEMINI_API_KEY', key: 'AQ.test', model: 'gemini-2.5-flash', base: 'https://generativelanguage.googleapis.com/v1beta' }
    );
    assert.equal(result.text, 'salom');
    assert.equal(urls.length, 2);
    assert.match(urls[1], /^https:\/\/aiplatform\.googleapis\.com\/v1\/publishers\/google\/models\/gemini-2\.5-flash:generateContent\?key=AQ\.test$/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('DeepSeek: OpenAI mosligida /chat/completions, Bearer kalit bilan', async () => {
  const realFetch = globalThis.fetch;
  let seenUrl = '';
  let seenAuth = '';
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenAuth = String((init?.headers as Record<string, string>).Authorization);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'salom' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const deepseek = ADAPTERS.find((a) => a.id === 'deepseek')!;
    const [cred] = deepseek.credentials({ DEEPSEEK_API_KEY: ' sk-test ' });
    assert.equal(cred.model, 'deepseek-v4-flash');
    assert.equal(cred.key, 'sk-test');
    const result = await deepseek.chat({ purpose: 'chat', turns: [{ role: 'user', text: 'q' }] }, cred);
    assert.equal(seenUrl, 'https://api.deepseek.com/chat/completions');
    assert.equal(seenAuth, 'Bearer sk-test');
    assert.equal(result.text, 'salom');
    assert.equal(result.provider, 'deepseek');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('parseOpenAIResponse: reasoning_content javob hisoblanmaydi, finish_reason qaytadi', () => {
  const parsed = parseOpenAIResponse({
    choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'Fikrlayapman...' } }],
  });
  assert.equal(parsed.text, '');
  assert.equal(parsed.finishReason, 'length');
});

test('DeepSeek: fikrlash o\'chirilgan, JSON rejimi yuboriladi; bo\'sh content xato bo\'ladi', async () => {
  const realFetch = globalThis.fetch;
  let sentBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    sentBody = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'uzun fikr' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;
  try {
    const deepseek = ADAPTERS.find((a) => a.id === 'deepseek')!;
    const [cred] = deepseek.credentials({ DEEPSEEK_API_KEY: 'sk-test' });
    await assert.rejects(
      () => deepseek.chat({ purpose: 'chat', turns: [{ role: 'user', text: 'q' }], json: true }, cred),
      (error: unknown) =>
        error instanceof ProviderError && error.message.includes('bo\'sh javob') && error.message.includes('max_tokens')
    );
    assert.deepEqual(sentBody.thinking, { type: 'disabled' });
    assert.deepEqual(sentBody.response_format, { type: 'json_object' });
    assert.equal(sentBody.model, 'deepseek-v4-flash');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('router: bo\'sh javob bergan provayder keyingisiga o\'tadi (foydalanuvchiga bo\'sh javob chiqmaydi)', async () => {
  const router = createRouter({
    adapters: [
      fake('gemini', { behave: async () => ({ text: '', toolCalls: [], provider: 'gemini', model: 'm' }) }),
      fake('deepseek', { behave: async () => ({ text: '', toolCalls: [], provider: 'deepseek', model: 'm' }) }),
      fake('openai'),
      fake('anthropic', { supportsTools: false }),
    ],
    env: () => ({}),
  });
  const result = await router.chat({ purpose: 'chat', turns: [{ role: 'user', text: 'q' }] });
  assert.equal(result.provider, 'openai');
  assert.ok(result.text.length > 0);
});

test('ADAPTERS: kalit yo\'q bo\'lsa hech qanday credential chiqmaydi', () => {
  for (const adapter of ADAPTERS) {
    assert.deepEqual(adapter.credentials({}), [], adapter.id);
  }
});
