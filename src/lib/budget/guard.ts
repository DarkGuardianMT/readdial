// Spending guard: wraps any provider and
//  1. refuses to send more than maxCharsPerRequest characters of page text,
//  2. sets money aside for each cloud request before it is sent, and refuses
//     the request if this month's spending plus what is set aside would pass
//     the budget; so requests sent at the same time, also from other windows,
//     cannot pass it together,
//  3. adds each request's reported cost to a monthly counter.
// The counter lives behind a small SpendStore interface, so the side panel
// keeps it in chrome.storage.local and Node scripts can keep it in memory.
// It counts what the provider reports, so it is an estimate. This is the
// second safety net; the first is a credit limit on the key itself.

import type { Limits } from '../settings/schema';
import { formatUsd } from './format';
import { pageTextLength } from '../untrusted';
import { ProviderError, type ChatMessage, type ChatOptions, type ChatProvider, type ChatResult, type Usage } from '../providers/types';
import { uiText } from '../i18n';

export interface SpendRecord {
  /** Calendar month the numbers belong to, "YYYY-MM" (local time). */
  month: string;
  costUsd: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Requests whose cost the provider did not report. */
  requestsWithoutCost: number;
  /**
   * Requests stopped after they were sent (cancelled or timed out). The
   * provider may have charged for them; their cost is not known.
   */
  interruptedRequests?: number;
  /** Requests that counted against the reader's own plan (ChatGPT); they are not in the numbers above. */
  planRequests?: number;
  /** Money set aside for requests on their way. */
  reserved?: Reservation[];
}

export interface Reservation {
  id: string;
  usd: number;
  /** When it was made (ms since 1970). */
  at: number;
}

/** A reservation this old belongs to a panel that closed mid-request; it no longer counts. */
export const RESERVATION_TTL_MS = 10 * 60_000;
/** Set aside at least this much per request, also before any cost is known. */
export const MIN_RESERVE_USD = 0.001;

export interface SpendStore {
  load(): Promise<SpendRecord | null>;
  save(record: SpendRecord): Promise<void>;
}

export type BudgetErrorKind = 'too-long' | 'budget';

export class BudgetError extends Error {
  readonly kind: BudgetErrorKind;

  constructor(kind: BudgetErrorKind, message: string) {
    super(message);
    this.name = 'BudgetError';
    this.kind = kind;
  }
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function emptyRecord(month: string): SpendRecord {
  return { month, costUsd: 0, requests: 0, inputTokens: 0, outputTokens: 0, requestsWithoutCost: 0 };
}

/** The record for the current month; a record from an earlier month starts over at zero. */
export function currentRecord(stored: SpendRecord | null, now: Date): SpendRecord {
  const month = monthKey(now);
  return stored && stored.month === month ? stored : emptyRecord(month);
}

/** Reservations that still count at this moment. */
export function activeReservations(record: SpendRecord, nowMs: number): Reservation[] {
  return (record.reserved ?? []).filter((entry) => nowMs - entry.at < RESERVATION_TTL_MS);
}

/** What to set aside for the next request: twice the average cost so far, and at least MIN_RESERVE_USD. */
export function reserveFor(record: SpendRecord): number {
  const withCost = record.requests - record.requestsWithoutCost;
  const average = withCost > 0 ? record.costUsd / withCost : 0;
  return Math.max(MIN_RESERVE_USD, 2 * average);
}

export function addUsage(record: SpendRecord, usage: Usage | undefined): SpendRecord {
  return {
    ...record,
    requests: record.requests + 1,
    inputTokens: record.inputTokens + (usage?.inputTokens ?? 0),
    outputTokens: record.outputTokens + (usage?.outputTokens ?? 0),
    costUsd: record.costUsd + (usage?.costUsd ?? 0),
    requestsWithoutCost: record.requestsWithoutCost + (usage?.costUsd === undefined ? 1 : 0),
  };
}

/**
 * Characters of text the user supplied (the article), not our own prompt:
 * the paragraph itself, without the markers around it or the clicked
 * sentence that is quoted from it.
 */
export function userTextLength(messages: ChatMessage[]): number {
  return messages.filter((m) => m.role === 'user').reduce((sum, m) => sum + pageTextLength(m.content), 0);
}

/** Throws a BudgetError if this request must not be sent. */
export function checkRequest(input: {
  messages: ChatMessage[];
  limits: Limits;
  record: SpendRecord;
  costsMoney: boolean;
  /** Already set aside for other requests on their way. */
  reservedUsd?: number;
  /** To set aside for this request. */
  reserveUsd?: number;
}): void {
  const length = userTextLength(input.messages);
  if (length > input.limits.maxCharsPerRequest) {
    throw new BudgetError('too-long', uiText().details.budgetTooLong(length, input.limits.maxCharsPerRequest));
  }
  if (!input.costsMoney) return;
  const spent = input.record.costUsd;
  const onTheWay = input.reservedUsd ?? 0;
  const budget = input.limits.monthlyBudgetUsd;
  if (spent >= budget || spent + onTheWay + (input.reserveUsd ?? 0) > budget) {
    throw new BudgetError('budget', uiText().details.budgetUsedUp(formatUsd(budget), formatUsd(spent), onTheWay > 0));
  }
}

export interface GuardOptions {
  /** Read on every request, so changed settings apply at once. */
  getLimits: () => Limits | Promise<Limits>;
  store: SpendStore;
  now?: () => Date;
}

/** Runs fn alone: one at a time per lock, also across the extension's windows where Web Locks exist. */
function createSpendLock(): <T>(fn: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
    const run = () => (locks ? (locks.request('readdial-spend', fn) as Promise<T>) : fn());
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
}

/** One lock for every guard in this page, so they never overwrite each other's counter. */
const spendLock = createSpendLock();

/** Stopped on the way: the request may have reached the provider and cost money. */
function wasInterrupted(error: unknown): boolean {
  return error instanceof ProviderError && (error.kind === 'aborted' || error.kind === 'timeout');
}

let reservationCount = 0;

/** Wraps a provider with the spending guard. The result is a provider too. */
export function withBudgetGuard(provider: ChatProvider, options: GuardOptions): ChatProvider {
  const now = options.now ?? (() => new Date());
  const update = (change: (record: SpendRecord) => SpendRecord) =>
    spendLock(async () => {
      const record = currentRecord(await options.store.load(), now());
      await options.store.save(change(record));
    });

  return {
    ...provider,
    async chat(messages: ChatMessage[], chatOptions?: ChatOptions): Promise<ChatResult> {
      const limits = await options.getLimits();
      if (!provider.sendsTextOffDevice) {
        checkRequest({ messages, limits, record: emptyRecord(monthKey(now())), costsMoney: false });
        return provider.chat(messages, chatOptions);
      }
      if (provider.paidByPlan) {
        // No money to watch: the plan has its own limit. Only counted, so the reader can see how many went out.
        checkRequest({ messages, limits, record: emptyRecord(monthKey(now())), costsMoney: false });
        const count = () =>
          update((record) => ({ ...record, planRequests: (record.planRequests ?? 0) + 1 })).catch((error: unknown) =>
            console.warn('ReadDial could not update the request counter', error),
          );
        try {
          const result = await provider.chat(messages, chatOptions);
          await count();
          return result;
        } catch (error) {
          if (wasInterrupted(error)) await count();
          throw error;
        }
      }

      // Check and set aside in one step, so two requests cannot both pass on the same numbers.
      const id = `${Date.now()}-${++reservationCount}-${Math.random().toString(36).slice(2, 8)}`;
      await spendLock(async () => {
        const record = currentRecord(await options.store.load(), now());
        const active = activeReservations(record, now().getTime());
        const reserveUsd = reserveFor(record);
        const reservedUsd = active.reduce((sum, entry) => sum + entry.usd, 0);
        checkRequest({ messages, limits, record, costsMoney: true, reservedUsd, reserveUsd });
        await options.store.save({ ...record, reserved: [...active, { id, usd: reserveUsd, at: now().getTime() }] });
      });
      const release = (record: SpendRecord): SpendRecord => ({
        ...record,
        reserved: activeReservations(record, now().getTime()).filter((entry) => entry.id !== id),
      });

      let result: ChatResult;
      try {
        result = await provider.chat(messages, chatOptions);
      } catch (error) {
        const interrupted = wasInterrupted(error);
        await update((record) => ({
          ...release(record),
          interruptedRequests: (record.interruptedRequests ?? 0) + (interrupted ? 1 : 0),
        })).catch(() => undefined);
        throw error;
      }
      // The answer is paid for: a failure to write the counter must not turn it into an error
      // that makes the reader ask (and pay) again.
      await update((record) => addUsage(release(record), result.usage)).catch((error: unknown) =>
        console.warn('ReadDial could not update the spending counter', error),
      );
      return result;
    },
  };
}

/** Keeps the counter in memory; for tests and Node scripts. */
export function createMemorySpendStore(initial: SpendRecord | null = null): SpendStore {
  let record = initial;
  return {
    async load() {
      return record;
    },
    async save(next) {
      record = next;
    },
  };
}
