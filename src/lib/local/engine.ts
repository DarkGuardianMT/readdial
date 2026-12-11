// The panel's side of the local model: starts the worker, loads one model at a
// time, and passes requests to it one by one (a graphics card gains nothing
// from two at once). The worker is injected, so this is unit-tested without
// WebGPU.

import { ProviderError, type ChatMessage, type ChatOptions, type ChatResult } from '../providers/types';
import type { LocalModelId } from './models';
import type { WorkerRequest, WorkerResponse } from './protocol';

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
  /** Requests run one after the other. */
  turn: Promise<void>;
  /** Set when the worker was stuck and ended: requests still in line go on with a new one. */
  restarted: boolean;
}

interface Request {
  onText?: (text: string) => void;
  /** The worker is still working on it, but has nothing to show yet. */
  onAlive?: () => void;
  resolve: (result: ChatResult) => void;
  reject: (error: ProviderError) => void;
}

const aborted = () => new ProviderError('aborted', 'The request was cancelled.');
/** Not "aborted": the paragraph that was waiting should show this and a Retry button. */
const stopped = () => new ProviderError('unavailable', 'The local model was stopped.');
const stuckAnswering = () =>
  new ProviderError('timeout', 'The local model stopped answering, so ReadDial restarted it.');
const stuckLoading = () =>
  new ProviderError('timeout', 'The local model stopped responding while it was loading.');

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

  constructor(private readonly options: LocalEngineOptions) {}

  getStatus = (): EngineStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Downloads the model if needed and loads it. Parts already downloaded are kept. */
  download(model: LocalModelId): Promise<void> {
    if (this.session?.model === model && this.session.downloading) return this.session.ready;
    return this.start(model, true).ready;
  }

  /** Stops a download or frees the graphics memory. */
  stop(): void {
    this.end(stopped());
    this.setStatus({ kind: 'idle' });
  }

  async chat(model: LocalModelId, messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
    if (options.signal?.aborted) throw aborted();
    if (this.session && this.session.model !== model && this.status.kind === 'downloading') {
      throw new ProviderError('unavailable', 'Another model is being downloaded. Try again when it is done.');
    }
    const session = this.session?.model === model ? this.session : this.start(model, false);
    const before = session.turn;
    let finished: () => void = () => {};
    const mine = new Promise<void>((resolve) => (finished = resolve));
    // The next request waits for this one and for everything before it, also
    // when this one gives up early.
    session.turn = before.then(() => mine);
    let workerFree: Promise<void> | null = null;
    try {
      // A cancelled request in line ends now, not when the model gets to it.
      await untilAborted(Promise.all([session.ready, before]), options.signal);
      if (this.session !== session) throw stopped();
      const job = this.run(session, messages, options);
      workerFree = job.workerFree;
      return await job.result;
    } catch (error) {
      // Waited in line behind an answer that got stuck: go on with the new worker.
      if (session.restarted && workerFree === null && !options.signal?.aborted) {
        return this.chat(model, messages, options);
      }
      throw error;
    } finally {
      if (workerFree) void workerFree.then(finished);
      else finished();
    }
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
          if (options.signal?.aborted) return;
          wait(ANSWER_SILENCE_MS);
          options.onText?.(text);
        },
        onAlive: () => {
          if (!options.signal?.aborted) wait(ANSWER_SILENCE_MS);
        },
      });
      options.signal?.addEventListener('abort', onAbort, { once: true });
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

  private start(model: LocalModelId, allowDownload: boolean): Session {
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
      turn: Promise.resolve(),
      restarted: false,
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
    worker.postMessage({ type: 'load', model, allowDownload });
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
    session.rejectReady(reason);
    for (const request of session.requests.values()) request.reject(reason);
  }

  private setStatus(status: EngineStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
