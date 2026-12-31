// The model in Chrome may start loading only when the model ReadDial used in
// Ollama is out of memory, however long that takes: two on a 6 GB card froze
// the computer. With the real hidden page, engine and Web Locks, and a fake
// Ollama and worker, so nothing is loaded here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { WorkerRequest } from '@/lib/local/protocol';
import { hostOffscreen } from '@/lib/local/offscreen-host';
import { OFFSCREEN_TARGET, type OffscreenAnswer, type OffscreenBody } from '@/lib/local/offscreen-protocol';
import * as oneModel from '@/lib/local/one-model';

/** Models in Ollama's memory. It keeps a model after an answer, until it is told to let go. */
let inOllama: string[];
/** What Ollama's memory held each time a worker in Chrome was told to load. */
let loadedBeside: string[][];
let ollama: 'open' | 'stuck' | 'closed';

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror = null;
  postMessage(message: WorkerRequest) {
    if (message.type !== 'load') return;
    loadedBeside.push([...inOllama]);
    setTimeout(() => this.onmessage?.({ data: { type: 'loaded', gpu: 'nvidia' } } as MessageEvent), 0);
  }
  terminate() {}
}

type Listener = (message: unknown, sender: unknown, sendResponse: (answer: unknown) => void) => unknown;
let hiddenPage: Listener;
const toHiddenPage = (body: OffscreenBody) =>
  new Promise<OffscreenAnswer>((resolve) => hiddenPage({ target: OFFSCREEN_TARGET, ...body }, {}, resolve as never));
const load = (takeOver: boolean) => toHiddenPage({ type: 'download', model: 'Qwen3.5-4B-q4f16_1-MLC', language: 'en', takeOver });

beforeEach(() => {
  fakeBrowser.reset();
  inOllama = [];
  loadedBeside = [];
  ollama = 'open';
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (ollama === 'closed') throw new TypeError('Failed to fetch');
    if (init?.body && ollama === 'open') {
      const { model } = JSON.parse(init.body as string) as { model: string };
      inOllama = inOllama.filter((name) => name !== model);
    }
    void input;
    return new Response(JSON.stringify({ models: inOllama.map((name) => ({ name })) }));
  });
  Object.assign(fakeBrowser.runtime as object, {
    onMessage: { addListener: (listener: Listener) => (hiddenPage = listener) },
    // The background script, as far as the hidden page asks it something.
    sendMessage: async (message: { type: string }) => {
      if (message.type !== 'readdial/make-room') return undefined;
      return oneModel.emptyOllama().then(() => true, () => false);
    },
  });
  hostOffscreen();
});
afterEach(async () => {
  await toHiddenPage({ type: 'stop', language: 'en' });
  await vi.waitFor(async () => expect((await navigator.locks.query()).held).toEqual([]), 3000);
  vi.unstubAllGlobals();
});

/** A request to Ollama that takes as long as the test wants; the model is in memory from its start. */
async function askOllama(model = 'qwen3.5:4b') {
  let finish = () => {};
  const answer = oneModel.whileBuiltInModelIsOff(model, new AbortController().signal, () => {
    inOllama.push(model);
    return new Promise<void>((resolve) => (finish = resolve));
  });
  await vi.waitFor(() => expect(inOllama).toContain(model));
  return { finish: () => (finish(), answer) };
}

describe('the model in Chrome beside one in Ollama', () => {
  it('unloads Ollama’s after a long request, also when "Use … in this window" waited in line for the card', async () => {
    const request = await askOllama();
    const loading = load(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(loadedBeside).toEqual([]);
    await request.finish();
    expect(await loading).toEqual({ ok: true });
    expect(loadedBeside).toEqual([[]]);
  });

  it('unloads every model ReadDial used there, not only the last one', async () => {
    await (await askOllama('gemma4:4b')).finish();
    await (await askOllama()).finish();
    await load(false);
    expect(loadedBeside).toEqual([[]]);
  });

  it('does not load while Ollama keeps its model anyway, and says why', async () => {
    await (await askOllama()).finish();
    ollama = 'stuck';
    expect(await load(true)).toMatchObject({ ok: false, kind: 'device', message: expect.stringContaining('Ollama') });
    expect(loadedBeside).toEqual([]);
    // The card is free again, so a later try can work.
    ollama = 'open';
    expect(await load(true)).toEqual({ ok: true });
    expect(loadedBeside).toEqual([[]]);
  }, 15_000);

  it('goes for the eval page’s own engine too', async () => {
    const { localEngine } = await import('@/lib/local/local-engine');
    await (await askOllama()).finish();
    await localEngine.download('Qwen3.5-4B-q4f16_1-MLC');
    localEngine.stop();
    expect(loadedBeside).toEqual([[]]);
  });

  it('loads when Ollama was closed since: then nothing of it is in memory', async () => {
    await (await askOllama()).finish();
    inOllama = [];
    ollama = 'closed';
    expect(await load(false)).toEqual({ ok: true });
  });
});
