import { describe, expect, it, vi } from 'vitest';
import { createOpenAICompatibleProvider, errorKindForStatus } from '@/lib/providers/openai-compatible';
import { createOpenRouterProvider, fetchOpenRouterKeyInfo } from '@/lib/providers/openrouter';
import { ProviderError } from '@/lib/providers/types';
import { describeProviderError } from '@/lib/providers/errors';
import { describeSimplifyError } from '@/lib/simplify/queue';
import { uiText } from '@/lib/i18n';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const okBody = {
  model: 'vendor/model-a',
  choices: [{ message: { role: 'assistant', content: '  De wet begint in 2027.  ' } }],
  usage: { prompt_tokens: 120, completion_tokens: 15, cost: 0.000042 },
};

describe('OpenAI-compatible provider', () => {
  it('sends the request and reads text, model and cost', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, okBody));
    const provider = createOpenRouterProvider({ apiKey: 'sk-test', model: 'vendor/model-a', fetch: fetchMock });

    const result = await provider.chat([{ role: 'user', content: 'Hallo' }], { maxTokens: 50, temperature: 0 });

    expect(result).toEqual({
      text: 'De wet begint in 2027.',
      model: 'vendor/model-a',
      usage: { inputTokens: 120, outputTokens: 15, costUsd: 0.000042 },
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'vendor/model-a',
      messages: [{ role: 'user', content: 'Hallo' }],
      max_tokens: 50,
      temperature: 0,
      // Companies that collect the text are left out.
      provider: { data_collection: 'deny' },
    });
  });

  it('says so when only companies that collect data run the model', async () => {
    const message = 'No endpoints found matching your data policy (Free model training). Configure: https://openrouter.ai/settings/privacy';
    const answer = (text: string) => async () => jsonResponse(404, { error: { code: 404, message: text } });
    const ask = (text: string) =>
      createOpenRouterProvider({ apiKey: 'k', model: 'm:free', fetch: answer(text) })
        .chat([{ role: 'user', content: 'Hoi' }])
        .catch((e: unknown) => e as ProviderError);

    const error = (await ask(message)) as ProviderError;
    expect(error.kind).toBe('data-policy');
    // Not OpenRouter's advice to change the account: that would not help.
    expect(describeProviderError(error)).toBe(uiText().errors['data-policy']);
    expect(describeSimplifyError(error)?.stopAll).toBe(true);
    expect(await ask('No endpoints found for m:free.')).toMatchObject({ kind: 'bad-request' });
  });

  it('reports why the model stopped', async () => {
    const body = { ...okBody, choices: [{ message: { content: 'Veel dijken' }, finish_reason: 'length' }] };
    const provider = createOpenRouterProvider({ apiKey: 'k', model: 'm', fetch: async () => jsonResponse(200, body) });
    expect((await provider.chat([{ role: 'user', content: 'Hallo' }])).finishReason).toBe('length');
  });

  it('marks cloud providers as sending text off the device', () => {
    expect(createOpenRouterProvider({ apiKey: 'k', model: 'm' }).sendsTextOffDevice).toBe(true);
  });

  it.each([
    [401, 'auth'],
    [402, 'credits'],
    [403, 'forbidden'],
    [429, 'rate-limit'],
    [400, 'bad-request'],
    [503, 'unavailable'],
  ] as const)('maps HTTP %i to %s and keeps the provider message', async (status, kind) => {
    const provider = createOpenAICompatibleProvider({
      id: 'x',
      label: 'X',
      baseUrl: 'https://example.test/v1',
      model: 'm',
      sendsTextOffDevice: true,
      fetch: async () => jsonResponse(status, { error: { code: status, message: 'provider says no' } }),
    });
    const error = await provider.chat([{ role: 'user', content: 'Hoi' }]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).kind).toBe(kind);
    expect((error as ProviderError).message).toBe('provider says no');
  });

  it('treats an error object inside an HTTP 200 reply as an error', async () => {
    const provider = createOpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: async () => jsonResponse(200, { error: { code: 502, message: 'upstream failed' } }),
    });
    await expect(provider.chat([{ role: 'user', content: 'Hoi' }])).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('reports a network failure', async () => {
    const provider = createOpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(provider.chat([{ role: 'user', content: 'Hoi' }])).rejects.toMatchObject({ kind: 'network' });
  });

  it('reports a cancelled request', async () => {
    const controller = new AbortController();
    const provider = createOpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    });
    const pending = provider.chat([{ role: 'user', content: 'Hoi' }], { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
  });

  describe('when the answer stops halfway', () => {
    /** Sends the status line at once; the body stops when the request does. */
    const halfAnswer: typeof fetch = async (_input, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"choices":'));
            init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
          },
        }),
      );

    it('reports a cancelled request, not an unreadable answer', async () => {
      const controller = new AbortController();
      const provider = createOpenRouterProvider({ apiKey: 'k', model: 'm', fetch: halfAnswer });
      const pending = provider.chat([{ role: 'user', content: 'Hoi' }], { signal: controller.signal });
      setTimeout(() => controller.abort(), 5);
      await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    });

    it('reports a timeout', async () => {
      const provider = createOpenAICompatibleProvider({
        id: 'x',
        label: 'X',
        baseUrl: 'https://example.test/v1',
        model: 'm',
        sendsTextOffDevice: true,
        timeoutMs: 5,
        fetch: halfAnswer,
      });
      await expect(provider.chat([{ role: 'user', content: 'Hoi' }])).rejects.toMatchObject({ kind: 'timeout' });
    });

    it('reports a lost connection, but keeps the status of a refusal', async () => {
      const chat = (status: number) =>
        createOpenRouterProvider({
          apiKey: 'k',
          model: 'm',
          fetch: async () =>
            new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('network error')) }), {
              status,
            }),
        }).chat([{ role: 'user', content: 'Hoi' }]);
      await expect(chat(200)).rejects.toMatchObject({ kind: 'network' });
      await expect(chat(429)).rejects.toMatchObject({ kind: 'rate-limit' });
    });
  });

  it('rejects a reply without choices', async () => {
    const provider = createOpenRouterProvider({ apiKey: 'k', model: 'm', fetch: async () => jsonResponse(200, {}) });
    await expect(provider.chat([{ role: 'user', content: 'Hoi' }])).rejects.toMatchObject({ kind: 'bad-response' });
  });

  it('maps less common statuses', () => {
    expect(errorKindForStatus(408)).toBe('timeout');
    expect(errorKindForStatus(504)).toBe('timeout');
    expect(errorKindForStatus(500)).toBe('unavailable');
  });
});

describe('fetchOpenRouterKeyInfo', () => {
  it('reads the credit limit of the key', async () => {
    const info = await fetchOpenRouterKeyInfo('k', async () =>
      jsonResponse(200, { data: { limit: 5, limit_remaining: 4.5, usage: 0.5 } }),
    );
    expect(info).toEqual({ limit: 5, limitRemaining: 4.5, usage: 0.5 });
  });

  it('reports a key without a limit', async () => {
    const info = await fetchOpenRouterKeyInfo('k', async () =>
      jsonResponse(200, { data: { limit: null, limit_remaining: null, usage: 0 } }),
    );
    expect(info?.limit).toBeNull();
  });

  it('returns null when the request fails', async () => {
    expect(await fetchOpenRouterKeyInfo('k', async () => jsonResponse(401, {}))).toBeNull();
  });
});
