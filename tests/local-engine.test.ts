import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANSWER_SILENCE_MS,
  INTERRUPT_SILENCE_MS,
  LOAD_SILENCE_MS,
  LocalEngine,
  type GpuClaim,
  type LocalEngineOptions,
  type WorkerLike,
} from '@/lib/local/engine';
import { describeLocalError } from '@/lib/local/errors';
import { claimGpu, claimGpuForSmallWindow, RELEASE_DELAY_MS, smallWindowHasGpu } from '@/lib/local/gpu-lock';
import { ALL_LOCAL_MODELS, CANDIDATE_MODELS, LOCAL_MODELS, formatGigabytes, getLocalModel, isLocalModelId } from '@/lib/local/models';
import type { WorkerRequest, WorkerResponse } from '@/lib/local/protocol';
import { checkLocalSupport } from '@/lib/local/support';
import { stripThinking } from '@/lib/local/text';
import type { ChatMessage } from '@/lib/providers/types';
import { createWebLLMProvider } from '@/lib/providers/webllm';

const QWEN = LOCAL_MODELS[0].id;
const QWEN_2B = LOCAL_MODELS[1].id;

class FakeWorker implements WorkerLike {
  sent: WorkerRequest[] = [];
  terminated = false;
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  postMessage(message: WorkerRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: WorkerResponse) {
    this.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  }
  chats() {
    return this.sent.filter((message) => message.type === 'chat');
  }
}

function setup(claimGpu?: LocalEngineOptions['claimGpu']) {
  const workers: FakeWorker[] = [];
  const onLoaded = vi.fn();
  const onMissing = vi.fn();
  const engine = new LocalEngine({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    onLoaded,
    onMissing,
    claimGpu,
  });
  const worker = (index = 0) => {
    const found = workers[index];
    if (!found) throw new Error(`no worker ${index}`);
    return found;
  };
  return { engine, workers, worker, onLoaded, onMissing };
}

const ask = (content: string): ChatMessage[] => [{ role: 'user', content }];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('LocalEngine', () => {
  it('downloads a model and reports progress', async () => {
    const { engine, worker, onLoaded } = setup();
    const download = engine.download(QWEN);
    expect(worker().sent).toEqual([{ type: 'load', model: QWEN, allowDownload: true }]);
    worker().reply({ type: 'progress', phase: 'downloading', progress: 0.4 });
    expect(engine.getStatus()).toEqual({ kind: 'downloading', model: QWEN, progress: 0.4 });
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await download;
    expect(engine.getStatus()).toEqual({ kind: 'ready', model: QWEN });
    expect(onLoaded).toHaveBeenCalledWith(QWEN);
  });

  it('never starts a download just to answer a request', async () => {
    const { engine, worker, onMissing } = setup();
    const chat = engine.chat(QWEN, ask('a'));
    expect(worker().sent[0]).toMatchObject({ type: 'load', allowDownload: false });
    worker().reply({ type: 'load-error', kind: 'model-missing', message: 'gone' });
    await expect(chat).rejects.toMatchObject({ kind: 'model-missing' });
    expect(onMissing).toHaveBeenCalledWith(QWEN);
  });

  it('runs requests one at a time and streams the text', async () => {
    const { engine, worker } = setup();
    const onText = vi.fn();
    const first = engine.chat(QWEN, ask('a'), { onText, maxTokens: 4096, responseFormat: 'json', jsonSchema: { type: 'object' } });
    const second = engine.chat(QWEN, ask('b'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    expect(worker().chats()).toHaveLength(1);
    expect(worker().chats()[0]).toMatchObject({ messages: ask('a'), maxTokens: 1536, jsonSchema: '{"type":"object"}' });

    worker().reply({ type: 'text', id: 1, text: 'Hal' });
    expect(onText).toHaveBeenCalledWith('Hal');
    worker().reply({ type: 'done', id: 1, text: 'Hallo', finishReason: 'stop' });
    expect(await first).toMatchObject({ text: 'Hallo', model: QWEN, finishReason: 'stop' });

    await tick();
    expect(worker().chats()).toHaveLength(2);
    worker().reply({ type: 'done', id: 2, text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
  });

  it('interrupts a cancelled request and then runs the next one', async () => {
    const { engine, worker } = setup();
    const controller = new AbortController();
    const onText = vi.fn();
    const first = engine.chat(QWEN, ask('a'), { signal: controller.signal, onText });
    const second = engine.chat(QWEN, ask('b'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    controller.abort();
    expect(worker().sent.at(-1)).toEqual({ type: 'interrupt' });
    worker().reply({ type: 'text', id: 1, text: 'late' });
    worker().reply({ type: 'done', id: 1, text: 'half', finishReason: 'abort' });
    await expect(first).rejects.toMatchObject({ kind: 'aborted' });
    expect(onText).not.toHaveBeenCalled();
    await tick();
    expect(worker().chats()).toHaveLength(2);
    worker().reply({ type: 'done', id: 2, text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
  });

  it('skips a request that was cancelled while it waited', async () => {
    const { engine, worker } = setup();
    const controller = new AbortController();
    const first = engine.chat(QWEN, ask('a'));
    const second = engine.chat(QWEN, ask('b'), { signal: controller.signal });
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    controller.abort();
    worker().reply({ type: 'done', id: 1, text: 'A', finishReason: 'stop' });
    await first;
    await expect(second).rejects.toMatchObject({ kind: 'aborted' });
    expect(worker().chats()).toHaveLength(1);
  });

  it('frees the old model before it loads another one', async () => {
    const { engine, worker } = setup();
    const old = engine.chat(QWEN, ask('a'));
    void engine.download(QWEN_2B).catch(() => {});
    expect(worker(0).terminated).toBe(true);
    await expect(old).rejects.toMatchObject({ kind: 'unavailable' });
    worker(1).reply({ type: 'progress', phase: 'downloading', progress: 0.1 });
    await expect(engine.chat(QWEN, ask('b'))).rejects.toThrow(/being downloaded/);
    expect(worker(1).terminated).toBe(false);
  });

  it('starts fresh after the graphics card was lost', async () => {
    const { engine, worker } = setup();
    const chat = engine.chat(QWEN, ask('a'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    worker().reply({ type: 'chat-error', id: 1, kind: 'device', message: 'lost' });
    await expect(chat).rejects.toMatchObject({ kind: 'device' });
    expect(engine.getStatus().kind).toBe('error');
    void engine.chat(QWEN, ask('a')).catch(() => {});
    expect(worker(1).sent[0]).toMatchObject({ type: 'load' });
  });

  it('stops a download', async () => {
    const { engine, worker } = setup();
    const download = engine.download(QWEN);
    engine.stop();
    await expect(download).rejects.toMatchObject({ kind: 'unavailable' });
    expect(worker().terminated).toBe(true);
    expect(engine.getStatus()).toEqual({ kind: 'idle' });
  });
});

function lastChatId(worker: FakeWorker): number {
  const chat = worker.chats().at(-1);
  if (chat?.type !== 'chat') throw new Error('no chat');
  return chat.id;
}

describe('LocalEngine priorities', () => {
  const lastChat = (worker: FakeWorker) => {
    const chat = worker.chats().at(-1);
    if (!chat || chat.type !== 'chat') throw new Error('no chat');
    return chat;
  };

  it('pauses a background answer for a click and runs it again afterwards', async () => {
    const { engine, worker } = setup();
    const background = engine.chat(QWEN, ask('paragraph 1'), { priority: 'background' });
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    expect(lastChat(worker()).messages[0]?.content).toBe('paragraph 1');

    const click = engine.chat(QWEN, ask('word'), { priority: 'user' });
    await tick();
    expect(worker().sent.at(-1)).toEqual({ type: 'interrupt' });
    // The stopped answer ends with half a text, which nobody gets to see.
    worker().reply({ type: 'done', id: 1, text: 'half', finishReason: 'abort' });
    await tick();
    expect(lastChat(worker()).messages[0]?.content).toBe('word');
    worker().reply({ type: 'done', id: 2, text: 'W', finishReason: 'stop' });
    expect((await click).text).toBe('W');

    await tick();
    expect(lastChat(worker()).messages[0]?.content).toBe('paragraph 1');
    worker().reply({ type: 'done', id: 3, text: 'P1', finishReason: 'stop' });
    expect((await background).text).toBe('P1');
  });

  it('lets clicks pass waiting background work, and a paused request goes first after them', async () => {
    const { engine, worker } = setup();
    const order: string[] = [];
    const send = (content: string, priority: 'user' | 'background') =>
      engine.chat(QWEN, ask(content), { priority }).then((result) => order.push(result.text));
    const all = [send('p1', 'background'), send('p2', 'background')];
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    all.push(send('w1', 'user'), send('w2', 'user'));
    await tick();
    worker().reply({ type: 'done', id: 1, text: 'cut', finishReason: 'abort' });
    for (let i = 0; i < 4; i++) {
      await tick();
      const chat = lastChat(worker());
      worker().reply({ type: 'done', id: chat.id, text: String(chat.messages[0]?.content), finishReason: 'stop' });
    }
    await Promise.all(all);
    expect(order).toEqual(['w1', 'w2', 'p1', 'p2']);
  });

  it('does not pause a click for another click', async () => {
    const { engine, worker } = setup();
    const first = engine.chat(QWEN, ask('a'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    const second = engine.chat(QWEN, ask('b'));
    await tick();
    expect(worker().sent.at(-1)?.type).toBe('chat');
    worker().reply({ type: 'done', id: 1, text: 'A', finishReason: 'stop' });
    expect((await first).text).toBe('A');
    await tick();
    worker().reply({ type: 'done', id: 2, text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
  });

  it('lets a click go first when it comes while the model is still loading', async () => {
    const { engine, worker } = setup();
    const background = engine.chat(QWEN, ask('p1'), { priority: 'background' });
    const click = engine.chat(QWEN, ask('w'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await tick();
    expect(worker().chats()).toHaveLength(1);
    expect(lastChat(worker()).messages[0]?.content).toBe('w');
    worker().reply({ type: 'done', id: 1, text: 'W', finishReason: 'stop' });
    expect((await click).text).toBe('W');
    await tick();
    worker().reply({ type: 'done', id: 2, text: 'P1', finishReason: 'stop' });
    expect((await background).text).toBe('P1');
  });
});

describe('LocalEngine when the worker gets stuck', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function setupWithFakeClock() {
    vi.useFakeTimers();
    return setup();
  }

  it('gives up at once on a request that is cancelled while it waits, and keeps the order', async () => {
    const { engine, worker } = setupWithFakeClock();
    const controller = new AbortController();
    const first = engine.chat(QWEN, ask('a'));
    const second = engine.chat(QWEN, ask('b'), { signal: controller.signal });
    const third = engine.chat(QWEN, ask('c'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(second).rejects.toMatchObject({ kind: 'aborted' });
    // The third still waits for the first.
    await vi.advanceTimersByTimeAsync(0);
    expect(worker().chats()).toHaveLength(1);
    worker().reply({ type: 'done', id: 1, text: 'A', finishReason: 'stop' });
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(worker().chats().map((chat) => chat.messages)).toEqual([ask('a'), ask('c')]);
    worker().reply({ type: 'done', id: lastChatId(worker()), text: 'C', finishReason: 'stop' });
    expect((await third).text).toBe('C');
  });

  it('gives up at once on a cancelled answer, and restarts a worker that does not stop', async () => {
    const { engine, worker, workers } = setupWithFakeClock();
    const controller = new AbortController();
    const first = engine.chat(QWEN, ask('a'), { signal: controller.signal });
    const second = engine.chat(QWEN, ask('b'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(first).rejects.toMatchObject({ kind: 'aborted' });
    expect(worker().sent.at(-1)).toEqual({ type: 'interrupt' });
    // The worker is still busy with the first answer: the second waits.
    await vi.advanceTimersByTimeAsync(INTERRUPT_SILENCE_MS - 1);
    expect(worker().chats()).toHaveLength(1);
    // It never answers: a new worker takes the second request.
    await vi.advanceTimersByTimeAsync(1);
    expect(worker(0).terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(worker(1).sent[0]).toEqual({ type: 'load', model: QWEN, allowDownload: false });
    worker(1).reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker(1).chats()[0]?.messages).toEqual(ask('b'));
    worker(1).reply({ type: 'done', id: lastChatId(worker(1)), text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
  });

  it('restarts a worker that stops answering, and the next request goes on', async () => {
    const { engine, worker } = setupWithFakeClock();
    const first = engine.chat(QWEN, ask('a'));
    const second = engine.chat(QWEN, ask('b'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    // Words and "still thinking" keep it alive.
    await vi.advanceTimersByTimeAsync(ANSWER_SILENCE_MS - 1);
    worker().reply({ type: 'alive', id: 1 });
    await vi.advanceTimersByTimeAsync(ANSWER_SILENCE_MS - 1);
    worker().reply({ type: 'text', id: 1, text: 'Hal' });
    await vi.advanceTimersByTimeAsync(ANSWER_SILENCE_MS - 1);
    expect(worker().terminated).toBe(false);
    // Then nothing more.
    const failed = expect(first).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(worker(0).terminated).toBe(true);
    expect(engine.getStatus()).toMatchObject({ kind: 'loading', model: QWEN });
    worker(1).reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    worker(1).reply({ type: 'done', id: lastChatId(worker(1)), text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
  });

  it('ends loading that stays silent, and tells why', async () => {
    const { engine, worker } = setupWithFakeClock();
    const chat = engine.chat(QWEN, ask('a'));
    const failed = expect(chat).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(LOAD_SILENCE_MS - 1);
    worker().reply({ type: 'progress', phase: 'loading', progress: 0.5 });
    await vi.advanceTimersByTimeAsync(LOAD_SILENCE_MS - 1);
    expect(worker().terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(worker().terminated).toBe(true);
    expect(engine.getStatus()).toMatchObject({ kind: 'error', model: QWEN, error: { kind: 'timeout' } });
  });

  it('does not restart a worker that answered in time', async () => {
    const { engine, worker, workers } = setupWithFakeClock();
    const chat = engine.chat(QWEN, ask('a'));
    worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    worker().reply({ type: 'done', id: 1, text: 'A', finishReason: 'stop' });
    await chat;
    await vi.advanceTimersByTimeAsync(LOAD_SILENCE_MS + ANSWER_SILENCE_MS);
    expect(workers).toHaveLength(1);
    expect(engine.getStatus()).toEqual({ kind: 'ready', model: QWEN });
  });
});

/** One graphics card shared by several windows, like the Web Lock in gpu-lock.ts, but free at once. */
function sharedGpu() {
  let held = false;
  const waiting: ((claim: GpuClaim) => void)[] = [];
  const claim = (): GpuClaim => {
    held = true;
    let released = false;
    return {
      release: () => {
        if (released) return Promise.resolve();
        released = true;
        held = false;
        const next = waiting.shift();
        if (next) next(claim());
        return Promise.resolve();
      },
    };
  };
  const claimGpu = (wait: boolean): Promise<GpuClaim | null> => {
    if (!held) return Promise.resolve(claim());
    if (!wait) return Promise.resolve(null);
    return new Promise((resolve) => waiting.push(resolve));
  };
  return { claimGpu, isHeld: () => held };
}

describe('LocalEngine with one graphics card for all windows', () => {
  it('loads in one window only; the other says where the model is', async () => {
    const gpu = sharedGpu();
    const first = setup(gpu.claimGpu);
    const second = setup(gpu.claimGpu);
    void first.engine.download(QWEN);
    await tick();
    expect(first.worker().sent).toEqual([{ type: 'load', model: QWEN, allowDownload: true }]);

    await expect(second.engine.chat(QWEN, ask('a'))).rejects.toMatchObject({ kind: 'elsewhere' });
    expect(second.worker().sent).toEqual([]);
    expect(second.engine.getStatus()).toMatchObject({ kind: 'error', model: QWEN, error: { kind: 'elsewhere' } });
  });

  it('lets another window take over once this one stops', async () => {
    const gpu = sharedGpu();
    const first = setup(gpu.claimGpu);
    const second = setup(gpu.claimGpu);
    void first.engine.download(QWEN);
    await tick();
    const moved = second.engine.download(QWEN, { takeOver: true });
    await tick();
    expect(second.worker().sent).toEqual([]);

    first.engine.stop();
    await tick();
    expect(second.worker().sent).toEqual([{ type: 'load', model: QWEN, allowDownload: true }]);
    second.worker().reply({ type: 'loaded', gpu: 'nvidia' });
    await moved;
    expect(second.engine.getStatus()).toEqual({ kind: 'ready', model: QWEN });
  });

  it('gives the card back when the model fails, and when a claim comes too late', async () => {
    const gpu = sharedGpu();
    const { engine, worker } = setup(gpu.claimGpu);
    void engine.download(QWEN).catch(() => {});
    await tick();
    worker().reply({ type: 'load-error', kind: 'device', message: 'Device was lost.' });
    expect(gpu.isHeld()).toBe(false);

    void engine.download(QWEN).catch(() => {});
    engine.stop();
    await tick();
    expect(gpu.isHeld()).toBe(false);
  });
});

describe('createWebLLMProvider', () => {
  it('keeps the text on the device', async () => {
    const chat = vi.fn().mockResolvedValue({ text: 'ok', model: QWEN });
    const provider = createWebLLMProvider({ model: QWEN, engine: { chat } });
    expect(provider.sendsTextOffDevice).toBe(false);
    await provider.chat(ask('a'), { temperature: 0 });
    expect(chat).toHaveBeenCalledWith(QWEN, ask('a'), { temperature: 0 });
  });
});

describe('stripThinking', () => {
  it('shows nothing until the thinking block is closed', () => {
    expect(stripThinking('<thi')).toBe('');
    expect(stripThinking('<think>\nhmm')).toBe('');
    expect(stripThinking('<think>\n\n</think>\n\nDe dijk')).toBe('De dijk');
  });

  it('leaves normal text alone', () => {
    expect(stripThinking('De dijk is hoog.')).toBe('De dijk is hoog.');
    expect(stripThinking('')).toBe('');
  });
});

describe('describeLocalError', () => {
  const named = (name: string, message: string) => Object.assign(new Error(message), { name });

  it('maps what can go wrong to an error kind', () => {
    expect(describeLocalError(named('QuotaExceededError', 'full')).kind).toBe('storage');
    expect(describeLocalError(named('DeviceLostError', 'The device was lost')).kind).toBe('device');
    expect(describeLocalError(named('ShaderF16SupportError', 'no f16')).kind).toBe('device');
    expect(describeLocalError(new TypeError('Failed to fetch')).kind).toBe('network');
    expect(describeLocalError(named('ContextWindowSizeExceededError', 'too many tokens')).kind).toBe('bad-response');
    expect(describeLocalError('odd').kind).toBe('bad-response');
  });
});

describe('checkLocalSupport', () => {
  const gpu = (adapter: { features: Set<string> } | null) => ({ gpu: { requestAdapter: async () => adapter } });

  it('needs WebGPU, a graphics card and 16-bit shaders', async () => {
    expect(await checkLocalSupport({})).toMatchObject({ ok: false });
    expect(await checkLocalSupport(gpu(null))).toMatchObject({ ok: false });
    expect(await checkLocalSupport(gpu({ features: new Set() }))).toMatchObject({ ok: false });
    expect(await checkLocalSupport(gpu({ features: new Set(['shader-f16']) }))).toEqual({ ok: true });
  });
});

describe('local models', () => {
  it('pins the weights to a revision and the library to a hash', () => {
    for (const model of ALL_LOCAL_MODELS) {
      expect(model.weightsUrl).toMatch(/^https:\/\/huggingface\.co\/mlc-ai\/.+\/resolve\/[0-9a-f]{40}\/$/);
      expect(model.lib.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(isLocalModelId(QWEN)).toBe(true);
    expect(isLocalModelId('other')).toBe(false);
    expect(formatGigabytes(1_080_000_000)).toBe('1.1 GB');
  });

  it('ships only libraries that ReadDial built itself', () => {
    // The ready-made ones have no license that allows this (docs/model-libraries.md).
    for (const { lib } of LOCAL_MODELS) expect(lib.file).toMatch(/-readdial\d+\.wasm$/);
  });

  it('names a library after its model, so Remove finds older ones too', () => {
    for (const { id, lib } of ALL_LOCAL_MODELS) expect(lib.file.startsWith(id.replace(/-MLC$/, '_'))).toBe(true);
  });

  it('can run a candidate but does not offer it to readers', () => {
    for (const { id } of CANDIDATE_MODELS) {
      expect(getLocalModel(id).id).toBe(id);
      expect(isLocalModelId(id)).toBe(false);
    }
  });
});

// With the real Web Lock (Node has them too), which is given back a moment
// after the worker ended.
describe('LocalEngine with the real lock', () => {
  afterEach(async () => {
    vi.useRealTimers();
    // Nothing may be left holding or waiting for the card.
    await vi.waitFor(async () => {
      const { held, pending } = await navigator.locks.query();
      expect([...(held ?? []), ...(pending ?? [])]).toEqual([]);
    }, 3 * RELEASE_DELAY_MS);
  });

  const started = (worker: () => FakeWorker) =>
    vi.waitFor(() => expect(worker().sent[0]).toMatchObject({ type: 'load' }), { timeout: 3 * RELEASE_DELAY_MS, interval: 10 });

  it('loads again after a stop, instead of blaming another window', async () => {
    const { engine, worker } = setup(claimGpu);
    void engine.download(QWEN).catch(() => {});
    await started(() => worker(0));
    engine.stop();
    const again = engine.download(QWEN_2B);
    await started(() => worker(1));
    worker(1).reply({ type: 'loaded', gpu: 'nvidia' });
    await again;
    expect(engine.getStatus()).toEqual({ kind: 'ready', model: QWEN_2B });
    engine.stop();
  });

  it('loads only the last of several quick starts', async () => {
    const { engine, worker, workers } = setup(claimGpu);
    void engine.download(QWEN).catch(() => {});
    void engine.download(QWEN_2B).catch(() => {});
    void engine.download(QWEN).catch(() => {});
    await started(() => worker(2));
    expect(workers.map((each) => each.sent.length)).toEqual([0, 0, 1]);
    engine.stop();
  });

  it('goes on with a new worker after the old one got stuck', async () => {
    const { engine, worker } = setup(claimGpu);
    const first = engine.chat(QWEN, ask('a'));
    const second = engine.chat(QWEN, ask('b'));
    await started(() => worker(0));
    vi.useFakeTimers();
    worker(0).reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.advanceTimersByTimeAsync(0);
    const failed = expect(first).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(ANSWER_SILENCE_MS);
    await failed;
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS);
    vi.useRealTimers();
    await started(() => worker(1));
    worker(1).reply({ type: 'loaded', gpu: 'nvidia' });
    await vi.waitFor(() => expect(worker(1).chats()).toHaveLength(1));
    worker(1).reply({ type: 'done', id: lastChatId(worker(1)), text: 'B', finishReason: 'stop' });
    expect((await second).text).toBe('B');
    engine.stop();
  });

  it('still says so when another window really has the card', async () => {
    const other = setup(claimGpu);
    void other.engine.download(QWEN).catch(() => {});
    await started(() => other.worker(0));
    const { engine } = setup(claimGpu);
    await expect(engine.chat(QWEN, ask('a'))).rejects.toMatchObject({ kind: 'elsewhere' });
    other.engine.stop();
  });

  it("tells a side panel when the small window's hidden page has the card, until it is free", async () => {
    expect(await smallWindowHasGpu()).toBe(false);
    const small = setup(claimGpuForSmallWindow);
    void small.engine.download(QWEN).catch(() => {});
    await started(() => small.worker(0));
    expect(await smallWindowHasGpu()).toBe(true);
    // A side panel finds the card taken, and knows by whom.
    const panel = setup(claimGpu);
    await expect(panel.engine.chat(QWEN, ask('a'))).rejects.toMatchObject({ kind: 'elsewhere' });
    small.engine.stop();
    // The mark goes only with the card, so the panel never sees the card taken without it.
    const free = claimGpu(true, new AbortController().signal);
    expect(await smallWindowHasGpu()).toBe(true);
    const claim = await free;
    await vi.waitFor(async () => expect(await smallWindowHasGpu()).toBe(false));
    await claim?.release();
  });

  it('does not count a side panel as the small window', async () => {
    const panel = setup(claimGpu);
    void panel.engine.download(QWEN).catch(() => {});
    await started(() => panel.worker(0));
    expect(await smallWindowHasGpu()).toBe(false);
    panel.engine.stop();
  });

  it('leaves the line when it stops waiting for another window', async () => {
    const other = setup(claimGpu);
    void other.engine.download(QWEN).catch(() => {});
    await started(() => other.worker(0));
    const { engine } = setup(claimGpu);
    void engine.download(QWEN, { takeOver: true }).catch(() => {});
    await tick();
    engine.stop();
    // Not stuck behind its own old place in line: it answers at once.
    await expect(engine.chat(QWEN, ask('a'))).rejects.toMatchObject({ kind: 'elsewhere' });
    other.engine.stop();
  });
});
