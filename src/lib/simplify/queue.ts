// Simplifies a page's paragraphs a few at a time and reports each paragraph's
// state as it changes, so the panel can show results as they arrive.
// Pure module: no browser or React APIs, so it is unit-tested directly.

import { BudgetError } from '../budget/guard';
import { isSimplifiable } from '../extract/paragraphs';
import { describeProviderError, errorLink, type ErrorLink } from '../providers/errors';
import { ProviderError, type ChatPriority } from '../providers/types';
import { isCloud } from '../settings/schema';
import { uiText } from '../i18n';

/** Two requests at a time: fast enough, and gentle on rate limits. */
export const SIMPLIFY_CONCURRENCY = 2;

/**
 * With the local model there is no fixed limit per page: it works this many
 * paragraphs ahead of the furthest paragraph the reader reached, so scrolling
 * on goes on and stopping stops it (the reader's choice, 19 Dec 2026). The
 * cloud keeps its limit (maxParagraphsPerPage), because each paragraph costs.
 */
export const LOCAL_AHEAD_PARAGRAPHS = 10;

/** How many of a page's paragraphs may be simplified at most: no limit with the local model. */
export function paragraphLimit(provider: string, limits: { maxParagraphsPerPage: number }): number {
  return isCloud(provider) ? limits.maxParagraphsPerPage : Infinity;
}

/**
 * Whether the paragraph at `index` is close enough to the reader to be
 * simplified ahead: within `ahead` paragraphs (of `indices`, the ones to
 * simplify) after the furthest one the reader reached. `reached` is a block
 * index, -1 before the reader saw any.
 */
export function withinReach(index: number, indices: readonly number[], reached: number, ahead: number): boolean {
  let seen = 0;
  let rank = -1;
  for (const other of indices) {
    if (other <= reached) seen++;
    if (other < index) rank++;
  }
  // rank: how many come before it, so the first paragraph has rank 0.
  return rank + 1 < seen + ahead;
}

export type ParagraphState =
  | { status: 'waiting' }
  /** text: what the model has written so far, if it streams. */
  | { status: 'working'; text?: string }
  | { status: 'done'; text: string }
  /** link: where the reader can do something about it. */
  | { status: 'error'; message: string; link?: ErrorLink; sayOnce?: true };

export interface QueueError {
  message: string;
  /** True when the next requests would fail the same way (budget, key, model). */
  stopAll: boolean;
  /** The cloud account has no credit left (HTTP 402). */
  link?: ErrorLink;
  /** Every paragraph has this same problem, so the panel says it once, above them all. */
  sayOnce?: true;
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
      error.kind === 'data-policy' ||
      error.kind === 'device' ||
      error.kind === 'elsewhere' ||
      error.kind === 'model-missing' ||
      error.kind === 'ollama-off' ||
      error.kind === 'ollama-blocked' ||
      error.kind === 'ollama-model' ||
      error.kind === 'plan-limit' ||
      error.kind === 'plan-refused' ||
      error.kind === 'sign-in';
    const link = errorLink(error);
    const sayOnce = error.kind.startsWith('ollama-');
    return { message: describeProviderError(error), stopAll, ...(link && { link }), ...(sayOnce && { sayOnce }) };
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
  /**
   * Work only this many paragraphs ahead of the furthest one the reader
   * reached (see reach and withinReach); what the reader asks for always
   * runs. Missing: no such limit.
   */
  ahead?: number;
  /** The furthest block the reader reached already, for `ahead`. */
  reached?: number;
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
   * The reader reached the block at `index` (it was on screen): with
   * `ahead`, the paragraphs up to that many after it may start.
   */
  reach(index: number): void;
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
  /** The article's paragraphs in page order, for `ahead`. */
  const listed = [...options.indices].sort((a, b) => a - b);
  let reached = options.reached ?? -1;
  /** Whether a paragraph not asked for may start by itself now. */
  const mayStart = (index: number) =>
    !paused && (options.ahead === undefined || withinReach(index, listed, reached, options.ahead));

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

  function fail(index: number, { message, link, sayOnce }: QueueError) {
    busy.delete(index);
    failed.add(index);
    report(index, { status: 'error', message, ...(link && { link }), ...(sayOnce && { sayOnce }) });
  }

  // The reader's own requests get one place more, so a click does not wait for
  // the paragraphs ahead of time, while fast clicks still cannot send many at once.
  const limitFor = (index: number) => (asked.has(index) ? concurrency + 1 : concurrency);

  function pump() {
    while (!controller.signal.aborted) {
      // What the reader asked for is at the front and always may start. Others
      // not while paused, nor too far ahead of the reader: those wait, in order.
      const at = pending.findIndex((index) => asked.has(index) || mayStart(index));
      if (at < 0) return;
      const index = pending[at] as number;
      if (running >= limitFor(index)) return;
      pending.splice(at, 1);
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
          fail(index, described);
          // The rest would fail the same way: stop instead of spending more requests.
          if (described.stopAll) {
            for (const next of pending.splice(0)) {
            asked.delete(next);
            fail(next, described);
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

  function reach(index: number) {
    if (controller.signal.aborted || index <= reached) return;
    reached = index;
    pump();
  }

  for (const index of options.indices) enqueue(index);
  pump();

  return {
    retry(index) {
      if (controller.signal.aborted || !failed.has(index)) return;
      enqueue(index);
      // The reader asked for it: while paused, or far ahead, it runs anyway.
      if (!mayStart(index)) askFor(index);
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
      // What is on screen was reached.
      if (indices.length > 0) reach(Math.max(...indices));
    },
    reach,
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
