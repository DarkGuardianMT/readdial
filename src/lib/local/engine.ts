// The panel's side of the local model: starts the worker, loads one model at a
// time, and passes requests to it one by one (a graphics card gains nothing
// from two at once). Requests the reader is waiting for go first: a background
// request that is running is stopped for them and started again afterwards.
// The worker is injected, so this is unit-tested without WebGPU.

import { ProviderError, type ChatMessage, type ChatOptions, type ChatPriority, type ChatResult, type Speed } from '../providers/types';
import type { LocalModelId } from './models';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { uiText } from '../i18n';

export type EngineStatus =
  | { kind: 'idle' }
  /** progress: 0 to 1 */
  | { kind: 'downloading'; model: LocalModelId; progress: number }
  | { kind: 'loading'; model: LocalModelId; progress: number }
  /** Loaded; its GPU programs are being compiled, which can take half a minute. */
  | { kind: 'preparing'; model: LocalModelId; progress: number }
  | { kind: 'ready'; model: LocalModelId }
  | { kind: 'error'; model: LocalModelId; error: ProviderError };

/** The part of Worker that is used here. */
export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface LocalEngineOptions {
  createWorker: () => WorkerLike;
  /** The model is on this device and works. */
  onLoaded?: (model: LocalModelId) => void;
  /** The browser no longer has the model (for example after clearing its data). */
  onMissing?: (model: LocalModelId) => void;
  /** An answer finished, with how fast it came. */
  onAnswer?: (model: LocalModelId, speed: Speed, outputTokens: number) => void;
  /**
   * Claims the graphics card for one model, across all windows: two copies of
   * a model do not fit in graphics memory, and on Windows trying can freeze
   * the computer instead of failing. Resolves to null when another window has
   * it (with `wait`, waits until it is free, or until `signal` gives up the
   * place in line). Without it, nothing is claimed.
   */
  claimGpu?: (wait: boolean, signal: AbortSignal) => Promise<GpuClaim | null>;
  /**
   * Awaited with the card claimed, right before the model loads: takes the model
   * ReadDial used in Ollama off it (one-model.ts). When it rejects, nothing loads.
   */
  makeRoom?: () => Promise<void>;
}

export interface GpuClaim {
  /** Gives the card back; settles once it can be claimed again, which takes a moment. */
  release: () => Promise<void>;
}

// A small model can get stuck repeating itself. An answer this long is never a
// simplified paragraph or a phrase list, so stop there.
const MAX_OUTPUT_TOKENS = 1536;

/**
 * How long the worker may stay silent before it counts as stuck. These are
 * not limits on the whole job: every sign of life starts the clock again.
 * - Loading: a download reports progress all the time, but preparing the
 *   graphics card is silent and took 30 s on an RTX 4050; slower cards need more.
 * - Answering: the first words of a long paragraph take a few seconds; after
 *   that a word arrives many times per second.
 * - Stopping: an interrupted answer ends at the next word.
 */
export const LOAD_SILENCE_MS = 5 * 60_000;
export const ANSWER_SILENCE_MS = 2 * 60_000;
export const INTERRUPT_SILENCE_MS = 10_000;

interface Session {
  model: LocalModelId;
  worker: WorkerLike;
  ready: Promise<void>;
  rejectReady: (error: ProviderError) => void;
  downloading: boolean;
  requests: Map<number, Request>;
  /** The request that has the worker, or null when it is free. */
  running: Running | null;
  /** Requests in line: "user" ones first, each group in order of arrival. */
  waiting: Waiter[];
  /** Set when the worker was stuck and ended: requests still in line go on with a new one. */
  restarted: boolean;
  /** Gives the graphics card back, or stops waiting for it (see claimGpu). */
  releaseGpu: () => void;
}

interface Running {
  priority: ChatPriority;
  /** Stops the answer so that a "user" request can go first. */
  preempt: () => void;
  /** Asked to make way before its answer started (the model was still loading). */
  preempted: boolean;
}

interface Waiter {
  priority: ChatPriority;
  start: () => void;
  fail: (error: ProviderError) => void;
}

interface Request {
  onText?: (text: string) => void;
  /** The worker is still working on it, but has nothing to show yet. */
  onAlive?: () => void;
  resolve: (result: ChatResult) => void;
  reject: (error: ProviderError) => void;
}

const aborted = () => new ProviderError('aborted', uiText().details.cancelled);
/** Not "aborted": the paragraph that was waiting should show this and a Retry button. */
const stopped = () => new ProviderError('unavailable', uiText().details.localStopped);
const stuckAnswering = () =>
  new ProviderError('timeout', uiText().details.localNotAnswering);
const stuckLoading = () =>
  new ProviderError('timeout', uiText().details.localNotLoading);

/** Waits for `promise`, but gives up at once when `signal` aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(aborted());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export class LocalEngine {
  private status: EngineStatus = { kind: 'idle' };
  private listeners = new Set<() => void>();
  private session: Session | null = null;
  private nextId = 1;
  /** Settles when this engine's newest claim on the graphics card is over and the card given back. */
  private lastClaim: Promise<void> = Promise.resolve();

  constructor(private readonly options: LocalEngineOptions) {}

  getStatus = (): EngineStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Downloads the model if needed and loads it. Parts already downloaded are kept.
   * With `takeOver`, waits for another window to free the graphics card instead of failing.
   */
  download(model: LocalModelId, { takeOver = false }: { takeOver?: boolean } = {}): Promise<void> {
    if (this.session?.model === model && this.session.downloading) return this.session.ready;
    return this.start(model, true, takeOver).ready;
  }

  /**
   * Loads a model that is on this device, ahead of the first request, without
   * downloading anything. Resolves when it is ready; fails like a request would.
   */
  prepare(model: LocalModelId): Promise<void> {
    if (this.session?.model === model) return this.session.ready;
    return this.start(model, false).ready;
  }

  /** Stops a download or frees the graphics memory. */
  stop(): void {
    this.end(stopped());
    this.setStatus({ kind: 'idle' });
  }

  async chat(model: LocalModelId, messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
    if (options.signal?.aborted) throw aborted();
    if (this.session && this.session.model !== model && this.status.kind === 'downloading') {
      throw new ProviderError('unavailable', uiText().details.otherDownload);
    }
    const session = this.session?.model === model ? this.session : this.start(model, false);
    const priority = options.priority ?? 'user';
    // True while this request has the worker: then it is not tried again on a new one.
    let onWorker = false;
    try {
      // A request that was paused for a "user" request goes back to the front of its group.
      for (let paused = false; ; paused = true) {
        // In line from the moment of the call, so requests keep their order.
        // A cancelled request in line ends now, not when the model gets to it.
        const slot = await this.acquire(session, priority, paused, options.signal);
        try {
          await untilAborted(session.ready, options.signal);
        } catch (error) {
          this.release(session);
          throw error;
        }
        if (this.session !== session) throw stopped();
        if (slot.preempted) {
          this.release(session);
          continue;
        }
        const preempted = { value: false };
        const job = this.run(session, messages, options, preempted);
        onWorker = true;
        // The next request starts once the worker is free, also when this one gave up early.
        void job.workerFree.then(() => this.release(session));
        const result = await job.result;
        if (!preempted.value) return result;
        onWorker = false;
        await job.workerFree;
      }
    } catch (error) {
      // Waited in line behind an answer that got stuck: go on with the new worker.
      if (session.restarted && !onWorker && !options.signal?.aborted) {
        return this.chat(model, messages, options);
      }
      throw error;
    }
  }

  /** Waits until this request may use the worker. A "user" request pauses a "background" one. */
  private acquire(
    session: Session,
    priority: ChatPriority,
    paused: boolean,
    signal: AbortSignal | undefined,
  ): Promise<Running> {
    if (signal?.aborted) return Promise.reject(aborted());
    if (!session.running && session.waiting.length === 0) return Promise.resolve(this.hold(session, priority));
    return new Promise<Running>((resolve, reject) => {
      const onAbort = () => {
        session.waiting = session.waiting.filter((other) => other !== waiter);
        reject(aborted());
      };
      const waiter: Waiter = {
        priority,
        start: () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(this.hold(session, priority));
        },
        fail: (error) => {
          signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      // "user" requests line up after the other "user" ones; a paused
      // "background" request goes before the other "background" ones.
      const firstBackground = session.waiting.findIndex((other) => other.priority === 'background');
      const at = priority === 'user' || paused ? (firstBackground < 0 ? session.waiting.length : firstBackground) : session.waiting.length;
      session.waiting.splice(at, 0, waiter);
      if (priority === 'user' && session.running?.priority === 'background') session.running.preempt();
    });
  }

  /** Gives the worker to a request; until its answer starts, making way only sets a flag. */
  private hold(session: Session, priority: ChatPriority): Running {
    const running: Running = {
      priority,
      preempted: false,
      preempt: () => {
        running.preempted = true;
      },
    };
    session.running = running;
    return running;
  }

  /** The worker is free: the next request in line gets it. */
  private release(session: Session): void {
    if (this.session !== session) return;
    session.running = null;
    session.waiting.shift()?.start();
  }

  /**
   * Sends one request. `result` settles as soon as the caller should move on
   * (also at once on cancel); `workerFree` once the worker can take the next
   * request. A worker that stays silent too long is ended.
   */
  private run(
    session: Session,
    messages: ChatMessage[],
    options: ChatOptions,
    /** Set when the answer was stopped for a "user" request; it is then only half a text. */
    preempted: { value: boolean },
  ): { result: Promise<ChatResult>; workerFree: Promise<void> } {
    const id = this.nextId++;
    let free: () => void = () => {};
    const workerFree = new Promise<void>((resolve) => (free = resolve));
    const result = new Promise<ChatResult>((resolve, reject) => {
      let silence: ReturnType<typeof setTimeout> | undefined;
      const wait = (ms: number) => {
        clearTimeout(silence);
        silence = setTimeout(() => this.restart(session), ms);
      };
      const finish = () => {
        clearTimeout(silence);
        session.requests.delete(id);
        options.signal?.removeEventListener('abort', onAbort);
        free();
      };
      const onAbort = () => {
        session.worker.postMessage({ type: 'interrupt' });
        reject(aborted());
        wait(INTERRUPT_SILENCE_MS);
      };
      session.requests.set(id, {
        resolve: (value) => {
          finish();
          // An interrupted answer ends normally but is only half a text.
          if (options.signal?.aborted) reject(aborted());
          else resolve(value);
        },
        reject: (error) => {
          finish();
          reject(error);
        },
        onText: (text) => {
          if (options.signal?.aborted || preempted.value) return;
          wait(ANSWER_SILENCE_MS);
          options.onText?.(text);
        },
        onAlive: () => {
          if (!options.signal?.aborted && !preempted.value) wait(ANSWER_SILENCE_MS);
        },
      });
      options.signal?.addEventListener('abort', onAbort, { once: true });
      if (session.running) {
        session.running.preempt = () => {
          if (preempted.value || options.signal?.aborted || !session.requests.has(id)) return;
          preempted.value = true;
          session.worker.postMessage({ type: 'interrupt' });
          wait(INTERRUPT_SILENCE_MS);
        };
      }
      wait(ANSWER_SILENCE_MS);
      session.worker.postMessage({
        type: 'chat',
        id,
        messages,
        maxTokens: Math.min(options.maxTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
        temperature: options.temperature ?? 0.2,
        ...(options.jsonSchema ? { jsonSchema: JSON.stringify(options.jsonSchema) } : {}),
      });
    });
    return { result, workerFree };
  }

  /** Ends a stuck worker. The model stays downloaded; the next request starts a new worker. */
  private restart(session: Session): void {
    if (this.session !== session) return;
    session.restarted = true;
    this.end(stuckAnswering());
    this.setStatus({ kind: 'idle' });
  }

  private start(model: LocalModelId, allowDownload: boolean, takeOver = false): Session {
    this.end(stopped());
    const worker = this.options.createWorker();
    let resolveReady: () => void = () => {};
    let rejectReady: (error: ProviderError) => void = () => {};
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    ready.catch(() => {}); // Also handled by whoever waits for it.
    const session: Session = {
      model,
      worker,
      ready,
      rejectReady,
      downloading: allowDownload,
      requests: new Map(),
      running: null,
      waiting: [],
      restarted: false,
      releaseGpu: () => {},
    };
    this.session = session;
    this.setStatus({ kind: 'loading', model, progress: 0 });

    // Loading that stays silent too long is stuck: end it, so nothing waits forever.
    let silence: ReturnType<typeof setTimeout> | undefined;
    const waitForLoad = () => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        if (this.session === session) this.fail(model, stuckLoading());
      }, LOAD_SILENCE_MS);
    };
    waitForLoad();
    ready.then(
      () => clearTimeout(silence),
      () => clearTimeout(silence),
    );

    worker.onmessage = ({ data }) => {
      if (this.session !== session) return;
      switch (data.type) {
        case 'progress':
          waitForLoad();
          this.setStatus({ kind: data.phase, model, progress: data.progress });
          break;
        case 'loaded':
          this.setStatus({ kind: 'ready', model });
          this.options.onLoaded?.(model);
          resolveReady();
          break;
        case 'load-error':
          if (data.kind === 'model-missing') this.options.onMissing?.(model);
          this.fail(model, new ProviderError(data.kind, data.message));
          break;
        case 'text':
          session.requests.get(data.id)?.onText?.(data.text);
          break;
        case 'alive':
          session.requests.get(data.id)?.onAlive?.();
          break;
        case 'done':
          if (data.speed && data.usage) this.options.onAnswer?.(model, data.speed, data.usage.outputTokens);
          session.requests.get(data.id)?.resolve({
            text: data.text,
            model,
            usage: data.usage,
            finishReason: data.finishReason,
            speed: data.speed,
          });
          break;
        case 'chat-error':
          // After losing the graphics card nothing works until a fresh start.
          if (data.kind === 'device') this.fail(model, new ProviderError(data.kind, data.message));
          else session.requests.get(data.id)?.reject(new ProviderError(data.kind, data.message));
          break;
      }
    };
    worker.onerror = (event) => {
      if (this.session === session) this.fail(model, new ProviderError('device', event.message || 'The local model stopped.'));
    };
    const load = () => worker.postMessage({ type: 'load', model, allowDownload });
    const claimGpu = this.options.claimGpu;
    if (!claimGpu) {
      load();
      return session;
    }
    // This engine's own previous claim must be over first: the card is given back
    // a moment after a worker ends, and until then a new claim would find it taken
    // and blame another window.
    const previous = this.lastClaim;
    let over: () => void = () => {};
    this.lastClaim = new Promise<void>((resolve) => (over = resolve));
    const giveUp = new AbortController();
    session.releaseGpu = () => giveUp.abort();
    const claiming = previous.then(() => (this.session === session ? claimGpu(takeOver, giveUp.signal) : null));
    claiming.then(
      (claim) => {
        if (!claim) {
          over();
          if (this.session === session) this.fail(model, new ProviderError('elsewhere', ''));
          return;
        }
        const release = () => void claim.release().then(over, over);
        if (this.session !== session) {
          release();
          return;
        }
        session.releaseGpu = release;
        (this.options.makeRoom?.() ?? Promise.resolve()).then(
          () => {
            if (this.session === session) load();
          },
          (error: unknown) => {
            if (this.session !== session) return;
            this.fail(model, error instanceof ProviderError ? error : new ProviderError('device', uiText().details.gpuNotClaimed));
          },
        );
      },
      () => {
        over();
        if (this.session === session) this.fail(model, new ProviderError('device', uiText().details.gpuNotClaimed));
      },
    );
    return session;
  }

  private fail(model: LocalModelId, error: ProviderError): void {
    this.end(error);
    this.setStatus({ kind: 'error', model, error });
  }

  private end(reason: ProviderError): void {
    const session = this.session;
    if (!session) return;
    this.session = null;
    session.worker.terminate();
    session.releaseGpu();
    session.rejectReady(reason);
    for (const request of session.requests.values()) request.reject(reason);
    for (const waiter of session.waiting.splice(0)) waiter.fail(reason);
  }

  private setStatus(status: EngineStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
