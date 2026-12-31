import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkOllama, createOllamaProvider, listOllamaModels, ollamaAllowCommand } from '@/lib/providers/ollama';
import { createTurns } from '@/lib/providers/turns';
import type { ChatOptions } from '@/lib/providers/types';

const LOCAL = { name: 'qwen3.5:4b', size: 3_300_000_000, capabilities: ['completion', 'thinking'] };
const QUESTION = [{ role: 'user' as const, content: 'Hallo' }];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** An answer in the given pieces, as Ollama streams it. */
function streamed(...pieces: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(encoder.encode(piece));
        controller.close();
      },
    }),
  );
}

const part = (content: string) => `${JSON.stringify({ message: { content }, done: false })}\n`;
const last = (extra: object = {}) =>
  `${JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', ...extra })}\n`;

/** A pretend Ollama; `chat` answers /api/chat. */
function ollama(chat: (init: RequestInit) => Response | Promise<Response>, models: object[] = [LOCAL]) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'http://127.0.0.1:11434/api/tags') return json({ models });
    if (url === 'http://127.0.0.1:11434/api/chat') return chat(init ?? {});
    throw new Error(`Unexpected request: ${url}`);
  });
}

function ask(fetchFn: ReturnType<typeof ollama>, options?: ChatOptions, model = 'qwen3.5:4b') {
  return createOllamaProvider({ model, fetch: fetchFn, turns: createTurns() }).chat(QUESTION, options);
}

const chatCalls = (fetchFn: ReturnType<typeof ollama>) =>
  fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/api/chat'));

afterEach(() => vi.useRealTimers());

describe('the models of Ollama', () => {
  it('leaves out cloud models and models that cannot write', async () => {
    const models = [
      LOCAL,
      { name: 'old-version:7b', size: 5 },
      { name: 'gemma4:cloud', size: 1 },
      { name: 'gpt-oss:120b-cloud', size: 1 },
      { name: 'renamed', size: 1, remote_host: 'https://ollama.com:443' },
      { name: 'renamed-too', size: 1, remote_model: 'gpt-oss:120b' },
      { name: 'embedder', size: 1, capabilities: ['embedding'] },
    ];
    expect(await listOllamaModels(async () => json({ models }))).toEqual([
      { name: 'qwen3.5:4b', sizeBytes: 3_300_000_000 },
      { name: 'old-version:7b', sizeBytes: 5 },
    ]);
  });
});

describe('checking the connection', () => {
  const answering = (show: number) => async (input: RequestInfo | URL) =>
    String(input).endsWith('/api/tags') ? json({ models: [LOCAL] }) : json({ error: 'model is required' }, show);

  it('says when Ollama is not running', async () => {
    const down = async () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await checkOllama(down)).toEqual({ kind: 'not-running' });
  });

  it('sees that Ollama refuses the extension although the list of models arrives', async () => {
    expect(await checkOllama(answering(403))).toEqual({ kind: 'blocked' });
  });

  it('sees it also when the list is refused', async () => {
    expect(await checkOllama(async () => new Response(null, { status: 403 }))).toEqual({ kind: 'blocked' });
  });

  it('gives the models when it is allowed', async () => {
    expect(await checkOllama(answering(400))).toEqual({
      kind: 'connected',
      models: [{ name: 'qwen3.5:4b', sizeBytes: 3_300_000_000 }],
    });
  });

  it('writes the command for this extension only', () => {
    expect(ollamaAllowCommand('win', 'chrome-extension://abc/')).toBe('setx OLLAMA_ORIGINS "chrome-extension://abc"');
    expect(ollamaAllowCommand('mac', 'chrome-extension://abc/')).toBe(
      'launchctl setenv OLLAMA_ORIGINS "chrome-extension://abc"',
    );
    expect(ollamaAllowCommand('linux', 'chrome-extension://abc/')).toBeNull();
  });
});

describe('asking Ollama', () => {
  it('reads an answer that arrives in pieces', async () => {
    const line = part('De café');
    // A line and a letter cut in two.
    const bytes = new TextEncoder().encode(line);
    const cut = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        const end = { prompt_eval_count: 90, eval_count: 10, load_duration: 1e9, prompt_eval_duration: 5e8, eval_duration: 2e9 };
        controller.enqueue(new TextEncoder().encode(part(' is open. ') + last(end)));
        controller.close();
      },
    });
    const seen: string[] = [];
    const fetchFn = ollama(() => new Response(body));

    expect(await ask(fetchFn, { onText: (text) => seen.push(text) })).toEqual({
      text: 'De café is open.',
      model: 'qwen3.5:4b',
      usage: { inputTokens: 90, outputTokens: 10, costUsd: 0 },
      finishReason: 'stop',
      speed: { firstTokenSeconds: 1.5, tokensPerSecond: 5 },
    });
    expect(seen).toEqual(['De café', 'De café is open. ']);
  });

  it('turns thinking off, sets the context and passes the shape of the answer', async () => {
    const fetchFn = ollama(() => streamed(part('{}'), last()));
    const schema = { type: 'object' };
    await ask(fetchFn, { maxTokens: 50, temperature: 0, responseFormat: 'json', jsonSchema: schema });
    expect(JSON.parse(chatCalls(fetchFn)[0]?.[1]?.body as string)).toEqual({
      model: 'qwen3.5:4b',
      messages: QUESTION,
      stream: true,
      think: false,
      truncate: false,
      shift: false,
      format: schema,
      options: { num_ctx: 4096, num_predict: 4096, temperature: 0 },
    });
  });

  it.each([
    ['a cloud model', 'gemma4:cloud', [LOCAL, { name: 'gemma4:cloud', size: 1 }]],
    ['a local name that became a cloud model', 'qwen3.5:4b', [{ ...LOCAL, remote_host: 'https://ollama.com:443' }]],
    ['a model that is not there', 'qwen3.5:9b', [LOCAL]],
  ])('never sends text to %s', async (_name, model, models) => {
    const fetchFn = ollama(() => streamed(last()), models);
    await expect(ask(fetchFn, {}, model)).rejects.toMatchObject({ kind: 'ollama-model' });
    expect(chatCalls(fetchFn)).toHaveLength(0);
  });

  it.each([
    [403, '', 'ollama-blocked'],
    [404, 'model not found', 'ollama-model'],
    [400, 'the input length exceeds the context length', 'bad-response'],
    [500, 'model requires more system memory than is available', 'device'],
  ])('explains status %i (%s)', async (status, error, kind) => {
    await expect(ask(ollama(() => json({ error }, status)))).rejects.toMatchObject({ kind });
  });

  it('stops an answer longer than asked for, and says it was cut off', async () => {
    let signal: AbortSignal | null | undefined;
    const fetchFn = ollama((init) => {
      signal = init.signal;
      return streamed(part('een '), part('twee '), part('drie '), part('vier '), last());
    });
    expect(await ask(fetchFn, { maxTokens: 2 })).toMatchObject({ finishReason: 'length' });
    expect(signal?.aborted).toBe(true);
  });

  it.each([
    ['apart from the answer', [1, 2, 3, 4].map(() => `${JSON.stringify({ message: { content: '', thinking: 'hm ' }, done: false })}\n`)],
    ['in the answer', [part('<think>'), part('hm '), part('hm '), part('</think>')]],
  ])('does not cut off a model that thinks although it is told not to (%s)', async (_name, thinking) => {
    const fetchFn = ollama(() => streamed(...thinking, part('De '), part('wet.'), last()));
    expect(await ask(fetchFn, { maxTokens: 2 })).toMatchObject({ text: 'De wet.', finishReason: 'stop' });
  });

  it('does not take half an answer for a whole one', async () => {
    await expect(ask(ollama(() => streamed(part('De wet'))))).rejects.toMatchObject({ kind: 'ollama-off' });
    const broken = `${part('De wet')}${JSON.stringify({ error: 'out of memory' })}\n`;
    await expect(ask(ollama(() => streamed(broken)))).rejects.toMatchObject({ kind: 'device' });
  });

  it('gives up when Ollama stays silent, and closes the request', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const silent = ollama(
      (init) =>
        new Promise((_resolve, reject) => {
          signal = init.signal;
          signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        }),
    );
    const answer = expect(ask(silent)).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await answer;
    expect(signal?.aborted).toBe(true);
  });
});

describe('one request at a time', () => {
  /** Work that ends when told to, or when its signal stops it. */
  function work(log: string[], name: string) {
    let finish = () => {};
    const run = (signal: AbortSignal) =>
      new Promise<string>((resolve, reject) => {
        log.push(name);
        finish = () => resolve(name);
        signal.addEventListener('abort', () => reject(new Error('stopped')));
      });
    return { run, finish: () => finish() };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it("lets the reader's request go first and starts the stopped one again", async () => {
    const turns = createTurns();
    const log: string[] = [];
    const [first, second, click] = [work(log, 'first'), work(log, 'second'), work(log, 'click')];
    const results = [
      turns.run('background', undefined, first.run),
      turns.run('background', undefined, second.run),
      turns.run('user', undefined, click.run),
    ];
    await settle();
    expect(log).toEqual(['first', 'click']);
    click.finish();
    await settle();
    first.finish();
    await settle();
    second.finish();
    expect(await Promise.all(results)).toEqual(['first', 'second', 'click']);
    expect(log).toEqual(['first', 'click', 'first', 'second']);
  });

  it("does not stop one of the reader's requests for another", async () => {
    const turns = createTurns();
    const log: string[] = [];
    const [one, two] = [work(log, 'one'), work(log, 'two')];
    const results = [turns.run('user', undefined, one.run), turns.run('user', undefined, two.run)];
    await settle();
    expect(log).toEqual(['one']);
    one.finish();
    await settle();
    two.finish();
    expect(await Promise.all(results)).toEqual(['one', 'two']);
  });

  it('forgets a request cancelled while it waits, and goes on after one that is running', async () => {
    const turns = createTurns();
    const log: string[] = [];
    const [running, waiting, after] = [work(log, 'running'), work(log, 'waiting'), work(log, 'after')];
    const stopRunning = new AbortController();
    const stopWaiting = new AbortController();
    const a = expect(turns.run('user', stopRunning.signal, running.run)).rejects.toThrow('stopped');
    const b = expect(turns.run('user', stopWaiting.signal, waiting.run)).rejects.toMatchObject({ kind: 'aborted' });
    const c = turns.run('user', undefined, after.run);
    stopWaiting.abort();
    await b;
    stopRunning.abort();
    await a;
    await settle();
    after.finish();
    expect(await c).toBe('after');
    expect(log).toEqual(['running', 'after']);
  });
});
