// The one local model in the hidden page (ModelHost), and the side panel and
// background script that use it through SharedModel. The real LocalEngine runs
// with a fake worker; the messages between the pages go through a direct call.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalEngine, type WorkerLike } from '@/lib/local/engine';
import { LOCAL_MODELS } from '@/lib/local/models';
import { ModelHost, type ModelHostOptions, type ModelRequest } from '@/lib/local/offscreen-host';
import { OFFSCREEN_TARGET, type OffscreenAnswer, type SharedStatus } from '@/lib/local/offscreen-protocol';
import type { WorkerRequest, WorkerResponse } from '@/lib/local/protocol';
import { SharedModel, type ModelTransport } from '@/lib/local/shared-model';
import { ProviderError, type ChatMessage } from '@/lib/providers/types';

const QWEN = LOCAL_MODELS[0].id;
const QWEN_2B = LOCAL_MODELS[1].id;
const ask = (content: string): ChatMessage[] => [{ role: 'user', content }];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

class FakeWorker implements WorkerLike {
  sent: WorkerRequest[] = [];
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  terminated = false;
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
    return this.sent.filter((message): message is Extract<WorkerRequest, { type: 'chat' }> => message.type === 'chat');
  }
}

/** The hidden page with its engine, and a way for "pages" to talk to it. */
function hiddenPage(options: Partial<ModelHostOptions> = {}) {
  const workers: FakeWorker[] = [];
  const engine = new LocalEngine({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const told: SharedStatus[] = [];
  const listeners = new Set<(status: SharedStatus) => void>();
  const gone = new Map<string, () => void>();
  const panels = new Set<string>();
  const onUnloaded = vi.fn();
  const host = new ModelHost({
    engine,
    panelInFront: async () => panels.size > 0,
    whenPanelGone: (owner) => new Promise<void>((resolve) => gone.set(owner, resolve)),
    broadcast: (status) => {
      told.push(status);
      for (const listener of listeners) listener(status);
    },
    onUnloaded,
    ...options,
  });
  let open = true;

  /** What a page would get back from runtime.sendMessage. */
  async function deliver(body: object): Promise<OffscreenAnswer | undefined> {
    if (!open) return undefined;
    const request = { target: OFFSCREEN_TARGET, ...body } as ModelRequest;
    try {
      return await host.answer(request);
    } catch (error) {
      const known = error instanceof ProviderError ? error : new ProviderError('unavailable', String(error));
      return { ok: false, kind: known.kind, message: known.message };
    }
  }

  /** A side panel (with `owner`) or the background script (without). */
  function client(owner?: string, extra: Partial<ModelTransport> = {}) {
    if (owner) panels.add(owner);
    const sent: object[] = [];
    const transport: ModelTransport = {
      send: async (body, mayOpen) => {
        sent.push(body);
        if (!open && mayOpen) open = true;
        return deliver(body);
      },
      listen: (onStatus) => listeners.add(onStatus),
      ...(owner ? { owner: async () => owner } : {}),
      ...extra,
    };
    return { model: new SharedModel(transport), sent };
  }

  const worker = (index = 0) => {
    const found = workers[index];
    if (!found) throw new Error(`no worker ${index}`);
    return found;
  };
  /** The model loads in the current worker. */
  const load = (index = 0) => worker(index).reply({ type: 'loaded', gpu: 'nvidia' });
  const closePanel = (owner: string) => {
    panels.delete(owner);
    gone.get(owner)?.();
  };
  return {
    engine,
    host,
    workers,
    worker,
    load,
    told,
    client,
    closePanel,
    onUnloaded,
    close: () => {
      open = false;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('one model for the small window and the side panel', () => {
  it('lets the side panel use the model the small window loaded, without loading it again', async () => {
    const page = hiddenPage();
    // The small window opened: the model starts loading.
    void page.host.answer({ target: OFFSCREEN_TARGET, type: 'warm', model: QWEN, language: 'tr' });
    page.load();
    await tick();
    // The panel opens and asks for a paragraph.
    const { model } = page.client('panel-1');
    const answer = model.chat(QWEN, ask('Een alinea.'), { priority: 'background' });
    await tick();
    expect(page.workers).toHaveLength(1);
    const chat = page.worker().chats()[0];
    page.worker().reply({ type: 'done', id: chat!.id, text: 'Sade.', finishReason: 'stop' });
    await expect(answer).resolves.toMatchObject({ text: 'Sade.' });
    expect(page.workers).toHaveLength(1);
    expect(page.worker().sent.filter((message) => message.type === 'load')).toHaveLength(1);
  });

  it('stops the background work at once when the reader clicks in the panel, and does it afterwards', async () => {
    const page = hiddenPage();
    const background = page.client();
    const panel = page.client('panel-1');
    const ahead = background.model.chat(QWEN, ask('Vooruit.'), { priority: 'background' });
    await tick();
    page.load();
    await tick();
    const first = page.worker().chats()[0]!;
    page.worker().reply({ type: 'text', id: first.id, text: 'Hal' });

    const click = panel.model.chat(QWEN, ask('Geklikt.'), { priority: 'user' });
    await tick();
    await tick();
    expect(page.worker().sent.at(-1)).toEqual({ type: 'interrupt' });
    // The half answer ends; the click goes first.
    page.worker().reply({ type: 'done', id: first.id, text: 'Hal', finishReason: 'stop' });
    await tick();
    await tick();
    const second = page.worker().chats()[1]!;
    expect(second.messages).toEqual(ask('Geklikt.'));
    page.worker().reply({ type: 'done', id: second.id, text: 'Voor jou.', finishReason: 'stop' });
    await expect(click).resolves.toMatchObject({ text: 'Voor jou.' });
    await tick();
    await tick();
    // The background paragraph starts again from the beginning.
    const third = page.worker().chats()[2]!;
    expect(third.messages).toEqual(ask('Vooruit.'));
    page.worker().reply({ type: 'done', id: third.id, text: 'Heel.', finishReason: 'stop' });
    await expect(ahead).resolves.toMatchObject({ text: 'Heel.' });
  });

  it('gives up a cancelled request at once, also before it reached the hidden page', async () => {
    const page = hiddenPage();
    const { model, sent } = page.client('panel-1');
    const controller = new AbortController();
    const answer = model.chat(QWEN, ask('Een.'), { signal: controller.signal });
    await tick();
    // On its way: the model is still loading. The panel does not wait for the hidden page's answer.
    controller.abort();
    await expect(answer).rejects.toMatchObject({ kind: 'aborted' });
    expect(sent.at(-1)).toMatchObject({ type: 'abort' });
    page.load();
    await tick();
    expect(page.worker().chats()).toEqual([]);

    // Cancelled before it was even sent: nothing goes to the hidden page.
    const before = sent.length;
    const never = new AbortController();
    const unsent = model.chat(QWEN, ask('Twee.'), { signal: never.signal });
    never.abort();
    await expect(unsent).rejects.toMatchObject({ kind: 'aborted' });
    expect(sent.slice(before).filter((body) => (body as { type: string }).type === 'chat')).toEqual([]);

    // A cancel that overtook its request: the request ends as soon as it arrives.
    const early = await page.host.answer({ target: OFFSCREEN_TARGET, type: 'abort', id: 'late' });
    expect(early).toEqual({ ok: true });
    await expect(
      page.host.answer({ target: OFFSCREEN_TARGET, type: 'chat', id: 'late', model: QWEN, language: 'en', messages: ask('x'), options: {} }),
    ).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('stops a closed panel’s requests, but not the model and not the others', async () => {
    const page = hiddenPage();
    const background = page.client();
    const panel = page.client('panel-1');
    const own = panel.model.chat(QWEN, ask('Paneel.'), { priority: 'background' });
    own.catch(() => {});
    await tick();
    const ahead = background.model.chat(QWEN, ask('Venster.'), { priority: 'background' });
    await tick();
    page.load();
    await tick();
    page.closePanel('panel-1');
    await tick();
    // The panel's answer was running: it is interrupted, the small window's goes on.
    expect(page.worker().sent.at(-1)).toEqual({ type: 'interrupt' });
    const [first] = page.worker().chats();
    expect(first!.messages).toEqual(ask('Paneel.'));
    page.worker().reply({ type: 'done', id: first!.id, text: 'Half', finishReason: 'stop' });
    await tick();
    await tick();
    const next = page.worker().chats().at(-1)!;
    expect(next.messages).toEqual(ask('Venster.'));
    await expect(own).rejects.toMatchObject({ kind: 'aborted' });
    page.worker().reply({ type: 'done', id: next.id, text: 'Klaar.', finishReason: 'stop' });
    await expect(ahead).resolves.toMatchObject({ text: 'Klaar.' });
    expect(page.engine.getStatus().kind).toBe('ready');
  });
});

describe('the hidden page unloads the model when nobody needs it', () => {
  const IDLE = 1000;

  it('after the idle time with no side panel open', async () => {
    vi.useFakeTimers();
    const page = hiddenPage({ idleMs: IDLE });
    void page.host.answer({ target: OFFSCREEN_TARGET, type: 'warm', model: QWEN, language: 'tr' });
    page.load();
    await vi.advanceTimersByTimeAsync(IDLE - 10);
    expect(page.onUnloaded).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(page.onUnloaded).toHaveBeenCalledTimes(1);
    expect(page.engine.getStatus().kind).toBe('idle');
  });

  it('not while a side panel is open, and after it closed', async () => {
    vi.useFakeTimers();
    const page = hiddenPage({ idleMs: IDLE });
    const panel = page.client('panel-1');
    const answer = panel.model.chat(QWEN, ask('Een.'));
    await vi.advanceTimersByTimeAsync(0);
    page.load();
    await vi.advanceTimersByTimeAsync(0);
    page.worker().reply({ type: 'done', id: page.worker().chats()[0]!.id, text: 'Ja.', finishReason: 'stop' });
    await answer;
    await vi.advanceTimersByTimeAsync(IDLE * 5);
    expect(page.onUnloaded).not.toHaveBeenCalled();
    expect(page.engine.getStatus().kind).toBe('ready');
    page.closePanel('panel-1');
    await vi.advanceTimersByTimeAsync(IDLE + 10);
    expect(page.onUnloaded).toHaveBeenCalledTimes(1);
  });

  it('not when a request came in while it looked whether a side panel is in front', async () => {
    vi.useFakeTimers();
    let answerPanel: (inFront: boolean) => void = () => {};
    const page = hiddenPage({ idleMs: IDLE, panelInFront: () => new Promise((resolve) => (answerPanel = resolve)) });
    void page.host.answer({ target: OFFSCREEN_TARGET, type: 'warm', model: QWEN, language: 'tr' });
    page.load();
    await vi.advanceTimersByTimeAsync(IDLE + 10);
    const answer = page.client().model.chat(QWEN, ask('Net op tijd.'));
    await vi.advanceTimersByTimeAsync(0);
    answerPanel(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.onUnloaded).not.toHaveBeenCalled();
    page.worker().reply({ type: 'done', id: page.worker().chats()[0]!.id, text: 'Ja.', finishReason: 'stop' });
    expect((await answer).text).toBe('Ja.');
    // Unused again: it is unloaded after the next idle time.
    await vi.advanceTimersByTimeAsync(IDLE + 10);
    answerPanel(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.onUnloaded).toHaveBeenCalledTimes(1);
  });

  it('not while an answer or a download is on its way', async () => {
    vi.useFakeTimers();
    const page = hiddenPage({ idleMs: IDLE });
    const background = page.client();
    const answer = background.model.chat(QWEN, ask('Lang.'), { priority: 'background' });
    await vi.advanceTimersByTimeAsync(0);
    page.load();
    await vi.advanceTimersByTimeAsync(IDLE * 3);
    expect(page.onUnloaded).not.toHaveBeenCalled();
    page.worker().reply({ type: 'done', id: page.worker().chats()[0]!.id, text: 'Ja.', finishReason: 'stop' });
    await answer;
    await vi.advanceTimersByTimeAsync(IDLE + 10);
    expect(page.onUnloaded).toHaveBeenCalledTimes(1);
  });
});

describe('the side panel follows the hidden page', () => {
  it('shows the download’s progress, and Stop and Remove reach the hidden page', async () => {
    const page = hiddenPage();
    const { model } = page.client('panel-1');
    const seen: string[] = [];
    model.subscribe(() => seen.push(model.getStatus().kind));
    await tick();
    const download = model.download(QWEN);
    await tick();
    page.worker().reply({ type: 'progress', phase: 'downloading', progress: 0.5 });
    expect(model.getStatus()).toEqual({ kind: 'downloading', model: QWEN, progress: 0.5 });
    model.stop();
    await expect(download).rejects.toBeInstanceOf(ProviderError);
    expect(model.getStatus().kind).toBe('idle');
    expect(seen).toContain('downloading');

    // Remove stops the model only if it is the one removed.
    void model.download(QWEN).catch(() => {});
    await tick();
    page.load(1);
    await tick();
    await model.stopIfUsing(QWEN_2B);
    expect(page.engine.getStatus().kind).toBe('ready');
    await model.stopIfUsing(QWEN);
    expect(page.engine.getStatus().kind).toBe('idle');
  });

  it('gets the reason when loading fails, as the small window shows it', async () => {
    const page = hiddenPage();
    const watcher = page.client();
    watcher.model.subscribe(() => {});
    // Warming does not fail; the reason comes in the status.
    const warming = page.host.answer({ target: OFFSCREEN_TARGET, type: 'warm', model: QWEN_2B, language: 'tr' });
    await tick();
    page.worker().reply({ type: 'load-error', kind: 'model-missing', message: 'Not here.' });
    await expect(warming).resolves.toEqual({ ok: true });
    const status = watcher.model.getStatus();
    expect(status.kind).toBe('error');
    expect(status.kind === 'error' && status.error).toBeInstanceOf(ProviderError);
    expect(status.kind === 'error' && status.error.kind).toBe('model-missing');
  });

  it('asks what the model is doing when it starts following, and a newer status wins', async () => {
    const page = hiddenPage();
    void page.host.answer({ target: OFFSCREEN_TARGET, type: 'warm', model: QWEN, language: 'tr' });
    page.load();
    await tick();
    const onStatus = vi.fn();
    const transport: ModelTransport = {
      send: async () => ({ ok: true, status: { kind: 'ready', model: QWEN } }),
      listen: () => {},
    };
    const model = new SharedModel(transport, { onStatus });
    model.subscribe(() => {});
    await tick();
    expect(model.getStatus()).toEqual({ kind: 'ready', model: QWEN });
    expect(onStatus).toHaveBeenCalledWith({ kind: 'ready', model: QWEN }, { kind: 'idle' });

    // A status told while the question was on its way is newer than the answer.
    let tell: (status: SharedStatus) => void = () => {};
    let answer: (value: OffscreenAnswer) => void = () => {};
    const later = new SharedModel({
      send: () => new Promise((resolve) => (answer = resolve)),
      listen: (onStatus) => (tell = onStatus),
    });
    later.subscribe(() => {});
    tell({ kind: 'loading', model: QWEN, progress: 0.2 });
    answer({ ok: true, status: { kind: 'idle' } });
    await tick();
    expect(later.getStatus()).toEqual({ kind: 'loading', model: QWEN, progress: 0.2 });
  });

  it('opens the hidden page for an answer, but not just to ask its status', async () => {
    const page = hiddenPage();
    page.close();
    const firstUse = vi.fn();
    const { model, sent } = page.client('panel-1', { firstUse });
    model.subscribe(() => {});
    await tick();
    expect(model.getStatus()).toEqual({ kind: 'idle' });
    const onAnswer = vi.fn();
    const counted = new SharedModel(
      { send: async (body, open) => (open ? page.host.answer({ target: OFFSCREEN_TARGET, ...body } as ModelRequest) : undefined) },
      { onAnswer },
    );
    const answer = counted.chat(QWEN, ask('Een.'));
    await tick();
    page.load();
    await tick();
    page.worker().reply({
      type: 'done',
      id: page.worker().chats()[0]!.id,
      text: 'Ja.',
      finishReason: 'stop',
      usage: { inputTokens: 5, outputTokens: 2 },
      speed: { firstTokenSeconds: 1, tokensPerSecond: 20 },
    });
    await answer;
    expect(onAnswer).toHaveBeenCalledWith(QWEN, { firstTokenSeconds: 1, tokensPerSecond: 20 }, 2);
    expect(sent).toEqual([{ type: 'status' }]);
    expect(firstUse).not.toHaveBeenCalled();
  });

  it('says once that the panel started using the model', async () => {
    const page = hiddenPage();
    const firstUse = vi.fn();
    const { model } = page.client('panel-1', { firstUse });
    const one = model.chat(QWEN, ask('Een.'));
    const two = model.chat(QWEN, ask('Twee.'));
    await tick();
    page.load();
    await tick();
    for (const chat of page.worker().chats()) page.worker().reply({ type: 'done', id: chat.id, text: 'Ja.', finishReason: 'stop' });
    await tick();
    for (const chat of page.worker().chats()) page.worker().reply({ type: 'done', id: chat.id, text: 'Ja.', finishReason: 'stop' });
    await Promise.all([one, two]);
    expect(firstUse).toHaveBeenCalledTimes(1);
  });
});
