import { describe, expect, it, vi } from 'vitest';
import {
  BudgetError,
  createMemorySpendStore,
  currentRecord,
  emptyRecord,
  monthKey,
  withBudgetGuard,
} from '@/lib/budget/guard';
import type { ChatProvider, ChatResult } from '@/lib/providers/types';
import { DEFAULT_SETTINGS, type Limits } from '@/lib/settings/schema';

const limits: Limits = { monthlyBudgetUsd: 1, maxCharsPerRequest: 100, maxParagraphsPerPage: 40 };
const december = () => new Date(2026, 11, 8);

function fakeProvider(result: Partial<ChatResult> = {}, sendsTextOffDevice = true): ChatProvider {
  return {
    id: 'fake',
    label: 'Fake',
    sendsTextOffDevice,
    chat: vi.fn(async () => ({
      text: 'ok',
      model: 'fake-model',
      usage: { inputTokens: 10, outputTokens: 2, costUsd: 0.25 },
      ...result,
    })),
  };
}

describe('month handling', () => {
  it('uses YYYY-MM keys', () => {
    expect(monthKey(new Date(2026, 0, 31))).toBe('2026-01');
    expect(monthKey(december())).toBe('2026-12');
  });

  it('starts a new month at zero', () => {
    const november = { ...emptyRecord('2026-11'), costUsd: 0.9, requests: 9 };
    expect(currentRecord(november, december())).toEqual(emptyRecord('2026-12'));
    expect(currentRecord(null, december())).toEqual(emptyRecord('2026-12'));
  });
});

describe('withBudgetGuard', () => {
  it('passes requests through and adds their cost to the counter', async () => {
    const store = createMemorySpendStore();
    const guarded = withBudgetGuard(fakeProvider(), { getLimits: () => limits, store, now: december });

    await guarded.chat([{ role: 'user', content: 'Hallo' }]);
    await guarded.chat([{ role: 'user', content: 'Hallo' }]);

    expect(await store.load()).toMatchObject({
      month: '2026-12',
      costUsd: 0.5,
      requests: 2,
      inputTokens: 20,
      outputTokens: 4,
      requestsWithoutCost: 0,
    });
  });

  it('refuses text longer than the per-request limit, without calling the provider', async () => {
    const provider = fakeProvider();
    const guarded = withBudgetGuard(provider, { getLimits: () => limits, store: createMemorySpendStore(), now: december });

    const error = await guarded.chat([{ role: 'user', content: 'x'.repeat(101) }]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).kind).toBe('too-long');
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('counts only user text against the limit, not our own system prompt', async () => {
    const guarded = withBudgetGuard(fakeProvider(), {
      getLimits: () => limits,
      store: createMemorySpendStore(),
      now: december,
    });
    await expect(
      guarded.chat([
        { role: 'system', content: 'p'.repeat(5000) },
        { role: 'user', content: 'Korte tekst.' },
      ]),
    ).resolves.toMatchObject({ text: 'ok' });
  });

  it('stops cloud requests once the monthly budget is used up', async () => {
    const provider = fakeProvider();
    const store = createMemorySpendStore({ ...emptyRecord('2026-12'), costUsd: 1 });
    const guarded = withBudgetGuard(provider, { getLimits: () => limits, store, now: december });

    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).rejects.toMatchObject({ kind: 'budget' });
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('allows requests again in a new month', async () => {
    const store = createMemorySpendStore({ ...emptyRecord('2026-11'), costUsd: 5 });
    const guarded = withBudgetGuard(fakeProvider(), { getLimits: () => limits, store, now: december });
    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).resolves.toBeDefined();
    expect((await store.load())?.month).toBe('2026-12');
  });

  it('a budget of 0 blocks all cloud requests', async () => {
    const guarded = withBudgetGuard(fakeProvider(), {
      getLimits: () => ({ ...limits, monthlyBudgetUsd: 0 }),
      store: createMemorySpendStore(),
      now: december,
    });
    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).rejects.toMatchObject({ kind: 'budget' });
  });

  it('does not count or block on-device providers', async () => {
    const store = createMemorySpendStore({ ...emptyRecord('2026-12'), costUsd: 99 });
    const guarded = withBudgetGuard(fakeProvider({}, false), { getLimits: () => limits, store, now: december });
    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).resolves.toBeDefined();
    expect((await store.load())?.requests).toBe(0);
  });

  it('counts requests whose cost was not reported', async () => {
    const store = createMemorySpendStore();
    const guarded = withBudgetGuard(fakeProvider({ usage: { inputTokens: 5, outputTokens: 1 } }), {
      getLimits: () => limits,
      store,
      now: december,
    });
    await guarded.chat([{ role: 'user', content: 'Hallo' }]);
    expect(await store.load()).toMatchObject({ costUsd: 0, requests: 1, requestsWithoutCost: 1 });
  });

  it('does not lose updates when requests finish at the same time', async () => {
    const store = createMemorySpendStore();
    const guarded = withBudgetGuard(fakeProvider({ usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } }), {
      getLimits: () => DEFAULT_SETTINGS.limits,
      store,
      now: december,
    });
    await Promise.all(Array.from({ length: 10 }, () => guarded.chat([{ role: 'user', content: 'Hallo' }])));
    expect((await store.load())?.requests).toBe(10);
    expect((await store.load())?.costUsd).toBeCloseTo(0.1);
  });
});
