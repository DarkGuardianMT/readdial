// Spending guard: wraps any provider and
//  1. refuses to send more than maxCharsPerRequest characters of user text,
//  2. refuses cloud requests once this month's spending reached the budget,
//  3. adds each request's reported cost to a monthly counter.
// The counter lives behind a small SpendStore interface, so the side panel
// keeps it in chrome.storage.local and Node scripts can keep it in memory.
// This is the second safety net; the first is a credit limit on the key itself.

import type { Limits } from '../settings/schema';
import { formatUsd } from './format';
import type { ChatMessage, ChatOptions, ChatProvider, ChatResult, Usage } from '../providers/types';

export interface SpendRecord {
  /** Calendar month the numbers belong to, "YYYY-MM" (local time). */
  month: string;
  costUsd: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Requests whose cost the provider did not report. */
  requestsWithoutCost: number;
}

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

/** Characters of text the user supplied (the article), not our own prompt. */
export function userTextLength(messages: ChatMessage[]): number {
  return messages.filter((m) => m.role === 'user').reduce((sum, m) => sum + m.content.length, 0);
}

/** Throws a BudgetError if this request must not be sent. */
export function checkRequest(input: {
  messages: ChatMessage[];
  limits: Limits;
  record: SpendRecord;
  costsMoney: boolean;
}): void {
  const length = userTextLength(input.messages);
  if (length > input.limits.maxCharsPerRequest) {
    throw new BudgetError(
      'too-long',
      `This text is ${length} characters; the limit per request is ${input.limits.maxCharsPerRequest}.`,
    );
  }
  if (input.costsMoney && input.record.costUsd >= input.limits.monthlyBudgetUsd) {
    throw new BudgetError(
      'budget',
      `This month's budget of $${formatUsd(input.limits.monthlyBudgetUsd)} is used up ($${formatUsd(input.record.costUsd)} spent). Raise it in Settings or wait for next month.`,
    );
  }
}

export interface GuardOptions {
  /** Read on every request, so changed settings apply at once. */
  getLimits: () => Limits | Promise<Limits>;
  store: SpendStore;
  now?: () => Date;
}

/** Wraps a provider with the spending guard. The result is a provider too. */
export function withBudgetGuard(provider: ChatProvider, options: GuardOptions): ChatProvider {
  const now = options.now ?? (() => new Date());
  // Requests can finish at the same time; queue the counter updates so
  // two of them never overwrite each other.
  let queue: Promise<unknown> = Promise.resolve();
  const recordUsage = (usage: Usage | undefined) => {
    const next = queue.then(async () => {
      const record = currentRecord(await options.store.load(), now());
      await options.store.save(addUsage(record, usage));
    });
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    ...provider,
    async chat(messages: ChatMessage[], chatOptions?: ChatOptions): Promise<ChatResult> {
      const limits = await options.getLimits();
      const record = currentRecord(await options.store.load(), now());
      checkRequest({ messages, limits, record, costsMoney: provider.sendsTextOffDevice });

      const result = await provider.chat(messages, chatOptions);
      if (provider.sendsTextOffDevice) await recordUsage(result.usage);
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
