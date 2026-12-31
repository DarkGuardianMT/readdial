// The local model as the side panel and the background script see it: it runs
// in the hidden page (offscreen-host.ts), and this passes requests there and
// follows what it does. The same methods as LocalEngine, so the rest of the
// panel does not notice the difference. The transport is injected, so this is
// unit-tested without Chrome.

import { uiLanguage, uiText } from '../i18n';
import { ProviderError, type ChatMessage, type ChatOptions, type ChatResult, type Speed } from '../providers/types';
import type { HelpLanguage } from '../settings/schema';
import type { EngineStatus } from './engine';
import type { LocalModelId } from './models';
import { fromSharedStatus, type OffscreenAnswer, type OffscreenBody, type SharedStatus } from './offscreen-protocol';

export interface ModelTransport {
  /**
   * Sends a request to the hidden page. With `open`, opens the page first when
   * it is not open; without, resolves to undefined then (nothing to ask).
   */
  send(body: OffscreenBody, open: boolean): Promise<OffscreenAnswer | undefined>;
  /** Calls `onStatus` with every status the hidden page tells. */
  listen?(onStatus: (status: SharedStatus) => void): void;
  /**
   * This side panel's id, once it holds its lock (see PANEL_LOCK_PREFIX): the
   * hidden page then stops its requests when it closes. Missing for the background script.
   */
  owner?: () => Promise<string>;
  /** Awaited before anything that loads the model: makes room for it on the graphics card (one-model.ts). */
  makeRoom?: () => Promise<void>;
  /** Called before the first answer is asked for. */
  firstUse?: () => void;
}

export interface SharedModelOptions {
  /** Every change of status, with the one before. */
  onStatus?: (next: EngineStatus, previous: EngineStatus) => void;
  /** An answer finished, with how fast it came. */
  onAnswer?: (model: LocalModelId, speed: Speed, outputTokens: number) => void;
}

const aborted = () => new ProviderError('aborted', uiText().details.cancelled);

/** Waits for `promise`, but gives up at once when `signal` aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(aborted());
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export class SharedModel {
  private status: EngineStatus = { kind: 'idle' };
  private listeners = new Set<() => void>();
  private following = false;
  /** Goes up with every status the hidden page tells, so an older answer to "status" does not overwrite it. */
  private told = 0;
  private used = false;

  constructor(
    private readonly transport: ModelTransport,
    private readonly options: SharedModelOptions = {},
  ) {}

  getStatus = (): EngineStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.follow();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Starts following the hidden page's status, once. */
  private follow(): void {
    if (this.following) return;
    this.following = true;
    void this.transport.owner?.();
    this.transport.listen?.((status) => {
      this.told++;
      this.setStatus(fromSharedStatus(status));
    });
    const before = this.told;
    void this.transport
      .send({ type: 'status' }, false)
      .then((answer) => {
        if (answer?.ok && 'status' in answer && this.told === before) this.setStatus(fromSharedStatus(answer.status));
      })
      .catch(() => {});
  }

  private setStatus(next: EngineStatus): void {
    const previous = this.status;
    this.status = next;
    this.options.onStatus?.(next, previous);
    for (const listener of this.listeners) listener();
  }

  private async request(body: OffscreenBody, open: boolean): Promise<OffscreenAnswer> {
    const answer = await this.transport.send(body, open);
    if (!answer) throw new ProviderError('unavailable', uiText().details.localStopped);
    if (!answer.ok) throw new ProviderError(answer.kind, answer.message);
    return answer;
  }

  /** Downloads the model if needed and loads it, in the hidden page. Resolves when it is ready. */
  async download(model: LocalModelId, { takeOver = false }: { takeOver?: boolean } = {}): Promise<void> {
    this.follow();
    await this.transport.makeRoom?.();
    await this.request({ type: 'download', model, takeOver, language: uiLanguage() }, true);
  }

  /** Stops a download or frees the graphics memory. Nothing to do when the hidden page is closed. */
  stop(): void {
    void this.transport.send({ type: 'stop', language: uiLanguage() }, false).catch(() => {});
  }

  /** Stops the model if it is this one, before its files are deleted. */
  async stopIfUsing(model: LocalModelId): Promise<void> {
    await this.transport.send({ type: 'remove', model }, false).catch(() => undefined);
  }

  async chat(
    model: LocalModelId,
    messages: ChatMessage[],
    options: ChatOptions = {},
    language: HelpLanguage = uiLanguage(),
  ): Promise<ChatResult> {
    const { signal, onText: _onText, ...rest } = options;
    if (signal?.aborted) throw aborted();
    if (!this.used) {
      this.used = true;
      this.transport.firstUse?.();
    }
    if (this.transport.makeRoom) await untilAborted(this.transport.makeRoom(), signal);
    const owner = this.transport.owner ? await untilAborted(this.transport.owner(), signal) : undefined;
    const id = crypto.randomUUID();
    const onAbort = () => void this.transport.send({ type: 'abort', id }, false).catch(() => {});
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const answer = await untilAborted(
        this.request({ type: 'chat', id, model, language, messages, options: rest, ...(owner ? { owner } : {}) }, true),
        signal,
      );
      if (!('result' in answer)) throw new ProviderError('bad-response', 'The local model gave no answer.');
      const { speed, usage } = answer.result;
      if (speed && usage) this.options.onAnswer?.(model, speed, usage.outputTokens);
      return answer.result;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }
}
