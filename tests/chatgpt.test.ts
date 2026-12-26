import { describe, expect, it, vi } from 'vitest';
import { CHATGPT_MODEL } from '@/lib/providers/chatgpt-model';
import { createChatGptProvider, strictSchema } from '@/lib/providers/chatgpt';
import { ProviderError } from '@/lib/providers/types';
import { describeSimplifyError } from '@/lib/simplify/queue';

/** The server's events, cut into pieces of `size` bytes: a piece can end anywhere, also inside a letter. */
function stream(events: unknown[], size = 7): Response {
  const bytes = new TextEncoder().encode(events.map((event) => `event: x\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join(''));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

const delta = (text: string) => ({ type: 'response.output_text.delta', delta: text });
const completed = { type: 'response.completed', response: { model: 'gpt-6-luna-1', usage: { input_tokens: 90, output_tokens: 12 } } };
const refusal = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code, message: 'server words' } }), { status });

const question = [
  { role: 'system' as const, content: 'Simplify.' },
  { role: 'user' as const, content: 'De tekst.' },
];

function provider(...answers: (Response | Error)[]) {
  const fetchMock = vi.fn(async (..._args: Parameters<typeof fetch>) => {
    const next = answers.shift();
    if (!next || next instanceof Error) throw next ?? new Error('no more answers');
    return next;
  });
  const getToken = vi.fn(async (refused?: string) => (refused ? 'token-2' : 'token-1'));
  return { chat: createChatGptProvider({ getToken, fetch: fetchMock }).chat, fetchMock, getToken };
}

const kindOf = (work: Promise<unknown>) => work.then(() => 'no error', (error: unknown) => (error as ProviderError).kind);

describe('ChatGPT provider', () => {
  it('asks the way the plan allows, and reads the streamed answer', async () => {
    const { chat, fetchMock } = provider(stream([delta('Eén '), delta('zin.'), completed]));
    const seen: string[] = [];
    const result = await chat(question, { maxTokens: 100, temperature: 0.2, onText: (text) => seen.push(text) });

    expect(result).toEqual({
      text: 'Eén zin.',
      model: 'gpt-6-luna-1',
      usage: { inputTokens: 90, outputTokens: 12 },
      finishReason: 'stop',
    });
    expect(seen).toEqual(['Eén ', 'Eén zin.']);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init.credentials).toBe('omit');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
    // No temperature and no token limit: the plan refuses both.
    expect(JSON.parse(init.body as string)).toEqual({
      model: CHATGPT_MODEL,
      instructions: 'Simplify.',
      input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'De tekst.' }] }],
      reasoning: { effort: 'none' },
      store: false,
      stream: true,
    });
  });

  it('sends a JSON schema with every object closed', () => {
    expect(strictSchema({ type: 'object', properties: { a: { type: 'array', items: { type: 'object', properties: {} } } } })).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { a: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: false } } },
    });
  });

  it('never takes a stream that ended early, or a failed one, for an answer', async () => {
    expect(await kindOf(provider(stream([delta('Half een')])).chat(question))).toBe('network');
    const failed = { type: 'response.failed', response: { error: { code: 'server_error', message: 'oops' } } };
    expect(await kindOf(provider(stream([delta('Half'), failed])).chat(question))).toBe('unavailable');
    expect((await provider(stream([delta('Half'), { type: 'response.incomplete' }])).chat(question)).finishReason).toBe('length');
  });

  it('cuts off an answer that runs on', async () => {
    const { chat } = provider(stream([delta('x'.repeat(50)), delta('x'.repeat(50)), completed]));
    expect(await chat(question, { maxTokens: 10 })).toMatchObject({ finishReason: 'length' });
  });

  it('asks for a new token once when the old one is refused', async () => {
    const good = provider(refusal(401, 'x'), stream([delta('Goed.'), completed]));
    expect((await good.chat(question)).text).toBe('Goed.');
    expect(good.getToken.mock.calls).toEqual([[], ['token-1']]);
    expect((good.fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>).Authorization).toBe('Bearer token-2');

    const bad = provider(refusal(401, 'x'), refusal(401, 'x'));
    expect(await kindOf(bad.chat(question))).toBe('sign-in');
    expect(bad.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [429, 'subscription_sharing_usage_limit_exceeded', 'plan-limit'],
    [403, 'subscription_sharing_user_not_eligible', 'plan-refused'],
    [403, 'chatpass_v2_scope_not_authorized', 'sign-in'],
    [503, 'subscription_sharing_usage_unavailable', 'unavailable'],
    [429, 'slow_down', 'rate-limit'],
    [500, 'toString', 'unavailable'],
  ] as const)('maps HTTP %i %s to %s', async (status, code, kind) => {
    const { chat, fetchMock } = provider(refusal(status, code));
    expect(await kindOf(chat(question))).toBe(kind);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('finds the limit also when it comes inside the stream', async () => {
    const limit = { type: 'error', error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x' } };
    expect(await kindOf(provider(stream([limit])).chat(question))).toBe('plan-limit');
  });

  it('stops the queue at the limit and says it in our own words', async () => {
    const { chat } = provider(refusal(429, 'subscription_sharing_usage_limit_exceeded'));
    const error = await chat(question).catch((cause: unknown) => cause);
    expect(describeSimplifyError(error)).toEqual({ message: 'You reached your ChatGPT usage limit.', stopAll: true, link: 'usage' });
  });

  it('passes on why there is no token, and tells a stop from a lost connection', async () => {
    const signedOut = createChatGptProvider({
      getToken: async () => {
        throw new ProviderError('sign-in', 'x');
      },
      fetch: vi.fn(),
    });
    expect(await kindOf(signedOut.chat(question))).toBe('sign-in');
    expect(await kindOf(provider(new TypeError('Failed to fetch')).chat(question))).toBe('network');
    const stopped = provider(stream([completed]));
    expect(await kindOf(stopped.chat(question, { signal: AbortSignal.abort() }))).toBe('aborted');
    expect(stopped.fetchMock).not.toHaveBeenCalled();
  });
});
