// The panel's side of the local model: starts the worker, loads one model at a
// time, and passes requests to it one by one (a graphics card gains nothing
// from two at once). The worker is injected, so this is unit-tested without
// WebGPU.

import { ProviderError, type ChatMessage, type ChatOptions, type ChatResult, type ProviderErrorKind } from '../providers/types';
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

interface Session {
  model: LocalModelId;
  worker: WorkerLike;
  ready: Promise<void>;
  rejectReady: (error: ProviderError) => void;
  downloading: boolean;
  requests: Map<number, Request>;
  /** Requests run one after the other. */
  turn: Promise<void>;
}

interface Request {
  onText?: (text: string) => void;
  resolve: (result: ChatResult) => void;
  reject: (error: ProviderError) => void;
}

const aborted = () => new ProviderError('aborted', 'The request was cancelled.');
/** Not "aborted": the paragraph that was waiting should show this and a Retry button. */
const stopped = () => new ProviderError('unavailable', 'The local model was stopped.');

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
    session.turn = new Promise((resolve) => (finished = resolve));
    try {
      await session.ready;
      await before;
      if (options.signal?.aborted) throw aborted();
      if (this.session !== session) throw stopped();
      return await this.run(session, messages, options);
    } finally {
      finished();
    }
  }

  private async run(session: Session, messages: ChatMessage[], options: ChatOptions): Promise<ChatResult> {
    const id = this.nextId++;
    const interrupt = () => session.worker.postMessage({ type: 'interrupt' });
    options.signal?.addEventListener('abort', interrupt, { once: true });
    try {
      const result = await new Promise<ChatResult>((resolve, reject) => {
        session.requests.set(id, {
          resolve,
          reject,
          onText: (text) => {
            if (!options.signal?.aborted) options.onText?.(text);
          },
        });
        session.worker.postMessage({
          type: 'chat',
          id,
          messages,
          maxTokens: Math.min(options.maxTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
          temperature: options.temperature ?? 0.2,
          ...(options.jsonSchema ? { jsonSchema: JSON.stringify(options.jsonSchema) } : {}),
        });
      });
      // An interrupted answer ends normally but is only half a text.
      if (options.signal?.aborted) throw aborted();
      return result;
    } finally {
      session.requests.delete(id);
      options.signal?.removeEventListener('abort', interrupt);
    }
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
    };
    this.session = session;
    this.setStatus({ kind: 'loading', model, progress: 0 });

    worker.onmessage = ({ data }) => {
      if (this.session !== session) return;
      switch (data.type) {
        case 'progress':
          this.setStatus({ kind: data.phase, model, progress: data.progress });
          break;
        case 'loaded':
          this.setStatus({ kind: 'ready', model });
          this.options.onLoaded?.(model);
          resolveReady();
          break;
        case 'load-error':
          if (data.kind === 'model-missing') this.options.onMissing?.(model);
          this.fail(model, data.kind, data.message);
          break;
        case 'text':
          session.requests.get(data.id)?.onText?.(data.text);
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
          if (data.kind === 'device') this.fail(model, data.kind, data.message);
          else session.requests.get(data.id)?.reject(new ProviderError(data.kind, data.message));
          break;
      }
    };
    worker.onerror = (event) => {
      if (this.session === session) this.fail(model, 'device', event.message || 'The local model stopped.');
    };
    worker.postMessage({ type: 'load', model, allowDownload });
    return session;
  }

  private fail(model: LocalModelId, kind: ProviderErrorKind, message: string): void {
    const error = new ProviderError(kind, message);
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
