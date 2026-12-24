// One request at a time, the reader's own first: a "user" request goes before
// waiting "background" ones, and stops a "background" request that is running;
// that one starts again from the beginning afterwards. The model in Chrome has
// the same rule in its engine (local/engine.ts), tied to its worker.

import { ProviderError, type ChatPriority } from './types';
import { uiText } from '../i18n';

export interface Turns {
  /** `work` gets a signal that ends it, either for good or to let the reader's request go first. */
  run<T>(priority: ChatPriority, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T>;
}

interface Job {
  priority: ChatPriority;
  start(): Promise<void>;
  /** Stops the running work so another request can go first. */
  pause(): void;
}

export function createTurns(): Turns {
  let waiting: Job[] = [];
  let current: Job | null = null;

  function next(): void {
    if (current) return;
    const job = waiting.find(({ priority }) => priority === 'user') ?? waiting[0];
    if (!job) return;
    waiting = waiting.filter((other) => other !== job);
    current = job;
    void job.start().finally(() => {
      current = null;
      next();
    });
  }

  return {
    run<T>(priority: ChatPriority, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>) {
      return new Promise<T>((resolve, reject) => {
        const cancelled = () => new ProviderError('aborted', uiText().details.cancelled);
        if (signal?.aborted) {
          reject(cancelled());
          return;
        }
        let paused = new AbortController();
        const job: Job = {
          priority,
          pause: () => paused.abort(),
          async start() {
            paused = new AbortController();
            try {
              resolve(await work(signal ? AbortSignal.any([signal, paused.signal]) : paused.signal));
            } catch (error) {
              if (paused.signal.aborted && !signal?.aborted) {
                // Back to the front: it was the first of the background requests.
                waiting.unshift(job);
                return;
              }
              reject(error);
            }
            signal?.removeEventListener('abort', onAbort);
          },
        };
        /** Cancelled while it waits; running work hears the signal itself. */
        const onAbort = () => {
          if (!waiting.includes(job)) return;
          waiting = waiting.filter((other) => other !== job);
          reject(cancelled());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiting.push(job);
        if (priority === 'user' && current?.priority === 'background') current.pause();
        next();
      });
    },
  };
}
