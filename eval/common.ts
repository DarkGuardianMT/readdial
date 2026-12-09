// Helpers shared by the eval runners (Node only).

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BudgetError, createMemorySpendStore, withBudgetGuard } from '../src/lib/budget/guard';
import { describeProviderError } from '../src/lib/providers/errors';
import { createOpenRouterProvider } from '../src/lib/providers/openrouter';
import { ProviderError, type ChatProvider } from '../src/lib/providers/types';
import { DEFAULT_SETTINGS } from '../src/lib/settings/schema';

export function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "nvidia/nemotron-3-ultra:free" → "nemotron-3-ultra-free" */
export function modelFileName(model: string): string {
  return model
    .replace(/^[^/]*\//, '')
    .replace(/[^a-z0-9.]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

export function parseBudget(value: string): number {
  const budget = Number(value);
  if (!Number.isFinite(budget) || budget < 0) fail('--budget must be a number of US dollars, like 0.50.');
  return budget;
}

/**
 * The OpenRouter provider with the key from repository/.env, wrapped in the
 * extension's spending guard; here the budget is per run and kept in memory.
 */
export function createEvalProvider(
  modelArg: string | undefined,
  budget: number,
  dryRun: ChatProvider | null,
): { provider: ChatProvider; model: string } {
  let provider: ChatProvider;
  let model = 'echo';
  if (dryRun) {
    provider = dryRun;
  } else {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    model = (modelArg ?? process.env.READDIAL_MODEL ?? '').trim();
    if (!apiKey) fail('OPENROUTER_API_KEY is not set. Copy .env.example to .env and put your OpenRouter key in it.');
    if (!model) fail('No model given. Set READDIAL_MODEL in .env or pass --model <id>.');
    provider = createOpenRouterProvider({ apiKey, model });
  }
  const guarded = withBudgetGuard(provider, {
    getLimits: () => ({ ...DEFAULT_SETTINGS.limits, monthlyBudgetUsd: budget }),
    store: createMemorySpendStore(),
  });
  return { provider: guarded, model };
}

const RETRY_WAITS_MS = [15_000, 30_000, 60_000];
const RETRY_KINDS = new Set(['rate-limit', 'unavailable', 'timeout', 'network']);

export type Attempt<T> = { ok: true; value: T } | { ok: false; message: string; stopRun: boolean };

/**
 * Runs one request, waiting and trying again on rate limits and outages.
 * Budget, key and credit problems will not fix themselves: they stop the run.
 */
export async function withRetries<T>(label: string, run: () => Promise<T>): Promise<Attempt<T>> {
  for (let attempt = 0; ; attempt++) {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      const wait = RETRY_WAITS_MS[attempt];
      if (error instanceof ProviderError && RETRY_KINDS.has(error.kind) && wait !== undefined) {
        console.log(`${label} ${error.kind}, trying again in ${wait / 1000} s`);
        await sleep(wait);
        continue;
      }
      const message =
        error instanceof ProviderError
          ? describeProviderError(error)
          : error instanceof Error
            ? error.message
            : String(error);
      const kind = error instanceof ProviderError || error instanceof BudgetError ? error.kind : undefined;
      const stopRun = kind === 'budget' || kind === 'auth' || kind === 'credits' || kind === 'bad-request';
      return { ok: false, message, stopRun };
    }
  }
}

export function defaultReportDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'reports');
}

/** Writes <base>.md and <base>.json, adding -2, -3, … instead of overwriting. */
export function writeReport(outDir: string, base: string, markdown: string, data: unknown): string {
  mkdirSync(outDir, { recursive: true });
  let name = base;
  for (let n = 2; existsSync(join(outDir, `${name}.md`)); n++) name = `${base}-${n}`;
  const reportPath = join(outDir, `${name}.md`);
  writeFileSync(reportPath, markdown);
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
  return reportPath;
}
