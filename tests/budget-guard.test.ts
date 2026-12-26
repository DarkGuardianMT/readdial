import { describe, expect, it, vi } from 'vitest';
import {
  BudgetError,
  createMemorySpendStore,
  currentRecord,
  emptyRecord,
  monthKey,
  RESERVATION_TTL_MS,
  reserveFor,
  withBudgetGuard,
  type SpendStore,
} from '@/lib/budget/guard';
import { buildPhraseMessages } from '@/lib/phrases/analyze';
import { ProviderError, type ChatProvider, type ChatResult } from '@/lib/providers/types';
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

  it('counts the paragraph itself, not the markers or the clicked sentence sent with it', async () => {
    const guarded = withBudgetGuard(fakeProvider(), { getLimits: () => limits, store: createMemorySpendStore(), now: december });
    // 100 characters: exactly the limit.
    const paragraph = 'Het kabinet wil dat huurders minder betalen. ' + 'De wet komt in 2027 en geldt voor iedereen.'.padEnd(55, '.');
    expect(paragraph).toHaveLength(100);
    const ask = (text: string) =>
      guarded.chat(buildPhraseMessages(text, { level: 'B1', language: 'nl', helpLanguage: 'tr', focus: text.indexOf('kabinet') }));
    await expect(ask(paragraph)).resolves.toBeDefined();
    await expect(ask(`${paragraph}x`)).rejects.toMatchObject({ kind: 'too-long' });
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

  it('two guards on the same counter do not lose updates either', async () => {
    const store = createMemorySpendStore();
    const options = { getLimits: () => DEFAULT_SETTINGS.limits, store, now: december };
    const cost = { usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } };
    const a = withBudgetGuard(fakeProvider(cost), options);
    const b = withBudgetGuard(fakeProvider(cost), options);
    await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? a : b).chat([{ role: 'user', content: 'Hallo' }])));
    expect((await store.load())?.requests).toBe(6);
  });
});

describe('money set aside before sending', () => {
  /** A provider whose answers wait until release() is called. */
  function slowProvider(costUsd: number) {
    const waiting: (() => void)[] = [];
    const provider: ChatProvider = {
      id: 'slow',
      label: 'Slow',
      sendsTextOffDevice: true,
      chat: vi.fn(
        () =>
          new Promise<ChatResult>((resolve) =>
            waiting.push(() => resolve({ text: 'ok', model: 'm', usage: { inputTokens: 1, outputTokens: 1, costUsd } })),
          ),
      ),
    };
    return { provider, releaseAll: () => waiting.splice(0).forEach((go) => go()) };
  }

  it('sets aside twice the average cost so far, and at least a tenth of a cent', () => {
    expect(reserveFor(emptyRecord('2026-12'))).toBe(0.001);
    expect(reserveFor({ ...emptyRecord('2026-12'), costUsd: 0.04, requests: 10 })).toBeCloseTo(0.008);
  });

  it('does not let requests sent at the same time pass the budget together', async () => {
    // $0.004 spent in 1 request, so each new request sets aside $0.008. Budget $0.02.
    const store = createMemorySpendStore({ ...emptyRecord('2026-12'), costUsd: 0.004, requests: 1 });
    const { provider, releaseAll } = slowProvider(0.004);
    const guarded = withBudgetGuard(provider, {
      getLimits: () => ({ ...limits, monthlyBudgetUsd: 0.02 }),
      store,
      now: december,
    });
    const results = Array.from({ length: 5 }, () => guarded.chat([{ role: 'user', content: 'Hallo' }]).then(
      () => 'sent',
      (error: unknown) => (error as { kind?: string }).kind,
    ));
    await vi.waitFor(() => expect(provider.chat).toHaveBeenCalledTimes(2));
    releaseAll();
    expect(await Promise.all(results)).toEqual(['sent', 'sent', 'budget', 'budget', 'budget']);
    expect(await store.load()).toMatchObject({ costUsd: 0.012, requests: 3, reserved: [] });
  });

  it('frees the money when a request fails, and counts one stopped on the way', async () => {
    const store = createMemorySpendStore();
    const failing = (error: Error): ChatProvider => ({ ...fakeProvider(), chat: vi.fn(async () => Promise.reject(error)) });
    const options = { getLimits: () => limits, store, now: december };

    await expect(withBudgetGuard(failing(new ProviderError('auth', 'bad key', 401)), options).chat([{ role: 'user', content: 'a' }])).rejects.toThrow();
    expect(await store.load()).toMatchObject({ reserved: [], requests: 0 });

    await expect(withBudgetGuard(failing(new ProviderError('aborted', 'stopped')), options).chat([{ role: 'user', content: 'a' }])).rejects.toThrow();
    expect(await store.load()).toMatchObject({ reserved: [], interruptedRequests: 1 });
  });

  it('only counts requests on the reader’s own plan: they cost no money', async () => {
    // The month’s budget is used up, which has nothing to do with the plan.
    const store = createMemorySpendStore({ ...emptyRecord('2026-12'), costUsd: 100, requests: 7 });
    const provider = { ...fakeProvider(), paidByPlan: true };
    const guarded = withBudgetGuard(provider, { getLimits: () => limits, store, now: december });
    await guarded.chat([{ role: 'user', content: 'Hallo' }]);
    expect(await store.load()).toMatchObject({ planRequests: 1, requests: 7, costUsd: 100, requestsWithoutCost: 0 });
    expect((await store.load())?.reserved).toBeUndefined();

    // The limit per request still holds.
    const long = 'a'.repeat(limits.maxCharsPerRequest + 1);
    await expect(guarded.chat([{ role: 'user', content: long }])).rejects.toMatchObject({ kind: 'too-long' });
    expect(provider.chat).toHaveBeenCalledTimes(1);
    expect((await store.load())?.planRequests).toBe(1);
  });

  it('ignores money set aside by a panel that closed long ago', async () => {
    const old = { id: 'gone', usd: 5, at: december().getTime() - RESERVATION_TTL_MS - 1 };
    const store = createMemorySpendStore({ ...emptyRecord('2026-12'), reserved: [old] });
    const guarded = withBudgetGuard(fakeProvider(), { getLimits: () => limits, store, now: december });
    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).resolves.toBeDefined();
    expect((await store.load())?.reserved).toEqual([]);
  });

  it('still returns a paid answer when the counter cannot be written afterwards', async () => {
    const inner = createMemorySpendStore();
    let saves = 0;
    const store: SpendStore = {
      load: () => inner.load(),
      async save(record) {
        // The first save sets money aside; the one after the answer fails.
        if (++saves === 2) throw new Error('disk full');
        await inner.save(record);
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const guarded = withBudgetGuard(fakeProvider(), { getLimits: () => limits, store, now: december });
    await expect(guarded.chat([{ role: 'user', content: 'Hallo' }])).resolves.toMatchObject({ text: 'ok' });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
