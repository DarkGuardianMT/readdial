// Simplifies a page's paragraphs a few at a time and reports each paragraph's
// state as it changes, so the panel can show results as they arrive.
// Pure module: no browser or React APIs, so it is unit-tested directly.

import { BudgetError } from '../budget/guard';
import { isSimplifiable } from '../extract/paragraphs';
import { describeProviderError } from '../providers/errors';
import { ProviderError, type ChatPriority } from '../providers/types';
import { uiText } from '../i18n';

/** Two requests at a time: fast enough, and gentle on rate limits. */
export const SIMPLIFY_CONCURRENCY = 2;

export type ParagraphState =
  | { status: 'waiting' }
  /** text: what the model has written so far, if it streams. */
  | { status: 'working'; text?: string }
  | { status: 'done'; text: string }
  | { status: 'error'; message: string };

export interface QueueError {
  message: string;
  /** True when the next requests would fail the same way (budget, key, model). */
  stopAll: boolean;
}

/** Plain-language message for a failed paragraph; null when it was cancelled. */
export function describeSimplifyError(error: unknown): QueueError | null {
  if (error instanceof BudgetError) {
    if (error.kind === 'budget') return { message: error.message, stopAll: true };
    return {
      message: uiText().errors.tooLong(error.message),
      stopAll: false,
    };
  }
  if (error instanceof ProviderError) {
    if (error.kind === 'aborted') return null;
    // A rate limit stops the rest too: sending more now only earns more refusals.
    // "Try again" sends them once the reader has waited a moment.
    const stopAll =
      error.kind === 'rate-limit' ||
      error.kind === 'auth' ||
      error.kind === 'credits' ||
      error.kind === 'forbidden' ||
      error.kind === 'bad-request' ||
      error.kind === 'device' ||
      error.kind === 'elsewhere' ||
      error.kind === 'model-missing';
    return { message: describeProviderError(error), stopAll };
  }
  if (error instanceof DOMException && error.name === 'AbortError') return null;
  const detail = error instanceof Error ? error.message : String(error);
  return { message: uiText().errors.somethingWrong(detail), stopAll: false };
}

/**
 * Indices of the paragraphs to simplify: the first `max` paragraphs (not
 * headings) that are long enough to need it (see isSimplifiable).
 */
export function simplifiableIndices(blocks: readonly { kind: string; text: string }[], max: number): number[] {
  const indices: number[] = [];
  blocks.forEach((block, index) => {
    if (isSimplifiable(block) && indices.length < max) indices.push(index);
  });
  return indices;
}

/**
 * The order to simplify `todo` in when the reader looks at `onScreen`: the
 * paragraphs on screen first, then the ones below them (read next), then the
 * ones above (already scrolled past). Without anything on screen: unchanged.
 */
export function readingOrder(todo: readonly number[], onScreen: readonly number[]): number[] {
  const first = todo.filter((index) => onScreen.includes(index)).sort((a, b) => a - b);
  if (first.length === 0) return [...todo];
  const last = first[first.length - 1] as number;
  const rest = todo.filter((index) => !first.includes(index));
  return [...first, ...rest.filter((index) => index > last), ...rest.filter((index) => index < last)];
}

export interface SimplifyQueueOptions {
  /** Text of each block, by index. */
  texts: readonly string[];
  /** The indices to simplify, in reading order. */
  indices: readonly number[];
  concurrency?: number;
  /**
   * Simplifies one paragraph. `priority` is "user" for a paragraph the reader
   * asked for, so a local model pauses other work for it.
   */
  run: (text: string, signal: AbortSignal, onText: (text: string) => void, priority: ChatPriority) => Promise<string>;
  onChange: (index: number, state: ParagraphState) => void;
  describeError?: (error: unknown) => QueueError | null;
  /** Start paused (see SimplifyQueue.pause). */
  paused?: boolean;
}

export interface SimplifyQueue {
  /** Tries one failed paragraph again. */
  retry(index: number): void;
  /** Tries every failed paragraph again, in reading order. */
  retryFailed(): void;
  /**
   * Reorders the paragraphs still waiting by `readingOrder`, so the reader
   * does not wait for the rest of the page. Paragraphs already being
   * simplified, finished or failed are left alone.
   */
  prioritize(indices: readonly number[]): void;
  /** Simplifies this paragraph next, if it is still waiting. */
  moveToFront(index: number): void;
  /**
   * The reader asked for this paragraph: if it is still waiting, it starts at
   * once, as a "user" request. One such request may run beyond the usual
   * number at a time; more clicks wait, ahead of everything else, in the order
   * they came.
   */
  startNow(index: number): void;
  /**
   * Simplifies a text that was not on the list: one the reader picked on the
   * page, like startNow. Asking again for an index that is still busy changes
   * nothing.
   */
  add(index: number, text: string): void;
  /**
   * The reader paused reading: no paragraph starts by itself any more, and the
   * ones being simplified in the background stop now and wait again. What the
   * reader asks for (startNow, add, retry) still runs. Finished paragraphs stay.
   */
  pause(): void;
  /** Goes on where pause stopped, in the same order. */
  resume(): void;
  /** Stops everything; results that still arrive are ignored. */
  cancel(): void;
}

export function startSimplifyQueue(options: SimplifyQueueOptions): SimplifyQueue {
  const concurrency = Math.max(1, options.concurrency ?? SIMPLIFY_CONCURRENCY);
  const describeError = options.describeError ?? describeSimplifyError;
  const controller = new AbortController();
  const texts = [...options.texts];
  const pending: number[] = [];
  const busy = new Set<number>(); // waiting or working
  const failed = new Set<number>();
  /** Waiting paragraphs the reader asked for: at the front of `pending`, in the order asked. */
  const asked = new Set<number>();
  /** Paragraphs being simplified: their own stop, and whether a pause sent them back to wait. */
  const runs = new Map<number, { controller: AbortController; priority: ChatPriority; requeue: boolean; order: number }>();
  /** Paragraphs a pause sent back, by the order they had started in, so they go on in that order. */
  const requeued = new Map<number, number>();
  let started = 0;
  let paused = options.paused ?? false;
  let running = 0;

  const report = (index: number, state: ParagraphState) => {
    if (!controller.signal.aborted) options.onChange(index, state);
  };

  function enqueue(index: number) {
    if (busy.has(index) || texts[index] === undefined) return;
    failed.delete(index);
    busy.add(index);
    pending.push(index);
    report(index, { status: 'waiting' });
  }

  function fail(index: number, message: string) {
    busy.delete(index);
    failed.add(index);
    report(index, { status: 'error', message });
  }

  // The reader's own requests get one place more, so a click does not wait for
  // the paragraphs ahead of time, while fast clicks still cannot send many at once.
  const limitFor = (index: number) => (asked.has(index) ? concurrency + 1 : concurrency);

  function pump() {
    while (
      !controller.signal.aborted &&
      pending.length > 0 &&
      // While paused, only what the reader asked for (always at the front).
      (!paused || asked.has(pending[0] as number)) &&
      running < limitFor(pending[0] as number)
    ) {
      const index = pending.shift() as number;
      requeued.delete(index);
      start(index, asked.delete(index) ? 'user' : 'background');
    }
  }

  /** Puts a waiting paragraph after the others the reader asked for, and starts it if there is room. */
  function askFor(index: number) {
    const position = pending.indexOf(index);
    if (position >= 0) pending.splice(position, 1);
    pending.splice(asked.size, 0, index);
    asked.add(index);
    pump();
  }

  /** A paragraph a pause stopped: it waits again, first among the ones not asked for. */
  function requeue(index: number, order: number) {
    let at = asked.size;
    while (at < pending.length && (requeued.get(pending[at] as number) ?? Infinity) < order) at++;
    pending.splice(at, 0, index);
    requeued.set(index, order);
    report(index, { status: 'waiting' });
  }

  function start(index: number, priority: ChatPriority) {
    running++;
    report(index, { status: 'working' });
    // Its own stop, for a pause; cancel() stops it too.
    const own = new AbortController();
    const stopOwn = () => own.abort();
    controller.signal.addEventListener('abort', stopOwn, { once: true });
    const run = { controller: own, priority, requeue: false, order: started++ };
    runs.set(index, run);
    options
      .run(texts[index] as string, own.signal, (text) => report(index, { status: 'working', text }), priority)
      .then(
        (text) => {
          // An answer stopped by a pause may be only half a text.
          if (run.requeue) return requeue(index, run.order);
          busy.delete(index);
          report(index, { status: 'done', text });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (run.requeue) return requeue(index, run.order);
          const described = describeError(error);
          if (!described) return;
          fail(index, described.message);
          // The rest would fail the same way: stop instead of spending more requests.
          if (described.stopAll) {
            for (const next of pending.splice(0)) {
            asked.delete(next);
            fail(next, described.message);
            }
          }
        },
      )
      .finally(() => {
        runs.delete(index);
        controller.signal.removeEventListener('abort', stopOwn);
        running--;
        pump();
      });
  }

  for (const index of options.indices) enqueue(index);
  pump();

  return {
    retry(index) {
      if (controller.signal.aborted || !failed.has(index)) return;
      enqueue(index);
      // The reader asked for it: while paused it runs anyway.
      if (paused) askFor(index);
      else pump();
    },
    retryFailed() {
      if (controller.signal.aborted) return;
      for (const index of [...failed].sort((a, b) => a - b)) enqueue(index);
      pump();
    },
    prioritize(indices) {
      const first = pending.filter((index) => asked.has(index));
      const rest = pending.filter((index) => !asked.has(index));
      pending.splice(0, pending.length, ...first, ...readingOrder(rest, indices));
    },
    moveToFront(index) {
      // Behind the paragraphs the reader asked for, which go first.
      const position = pending.indexOf(index);
      if (position > asked.size && !asked.has(index)) {
        pending.splice(position, 1);
        pending.splice(asked.size, 0, index);
      }
    },
    startNow(index) {
      if (controller.signal.aborted || !pending.includes(index) || asked.has(index)) return;
      askFor(index);
    },
    add(index, text) {
      if (controller.signal.aborted || busy.has(index)) return;
      texts[index] = text;
      enqueue(index);
      askFor(index);
    },
    pause() {
      if (controller.signal.aborted || paused) return;
      paused = true;
      for (const run of runs.values()) {
        if (run.priority === 'user') continue;
        run.requeue = true;
        run.controller.abort();
      }
    },
    resume() {
      if (controller.signal.aborted || !paused) return;
      paused = false;
      pump();
    },
    cancel() {
      controller.abort();
    },
  };
}
