// Runs a simplification prompt over an evaluation split and writes a
// Markdown report (plus the raw results as JSON) to ../reports/.
//
//   npm run eval -- --split dev
//   npm run eval -- --split dev --level A2 --model vendor/model-name
//   npm run eval -- --split test --final
//
// The API key is read from OPENROUTER_API_KEY in repository/.env, which git
// ignores. Uses the same provider, spending guard and prompt code as the
// extension.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { BudgetError, createMemorySpendStore, withBudgetGuard } from '../src/lib/budget/guard';
import { formatUsd } from '../src/lib/budget/format';
import { describeProviderError } from '../src/lib/providers/errors';
import { createOpenRouterProvider } from '../src/lib/providers/openrouter';
import { ProviderError, type ChatProvider } from '../src/lib/providers/types';
import { DEFAULT_SETTINGS, LEVELS, type Level } from '../src/lib/settings/schema';
import { LATEST_PROMPT_VERSION, PROMPT_VERSIONS, isPromptVersion } from '../src/lib/simplify/prompts';
import { simplifyParagraph } from '../src/lib/simplify/simplify';
import { runChecks } from './checks';
import { SPLITS, loadSplit, type Split } from './data';
import { renderReport, type ItemResult } from './report';

const HELP = `Usage: npm run eval -- [options]

  --split dev|test   Which paragraphs to use (default: dev)
  --final            Required with --split test: the test split is only for final results
  --prompt v1        Prompt version (default: ${LATEST_PROMPT_VERSION}; known: ${PROMPT_VERSIONS.join(', ')})
  --level A2|B1|B2   Target level (default: B1)
  --model <id>       OpenRouter model id (default: READDIAL_MODEL from .env)
  --ids a,b          Only these paragraph ids
  --limit <n>        Only the first n paragraphs
  --budget <usd>     Stop when this run has cost this much (default: 0.50)
  --dry-run          No model: echo each paragraph back, to test the pipeline
  --out <dir>        Where to write the report (default: ../reports)
  --help             Show this help`;

const RETRY_WAITS_MS = [15_000, 30_000, 60_000];
const RETRY_KINDS = new Set(['rate-limit', 'unavailable', 'timeout', 'network']);

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function localDate(date: Date): string {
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

/** A provider that answers with the paragraph itself: tests the pipeline for free. */
function echoProvider(): ChatProvider {
  return {
    id: 'dry-run',
    label: 'Dry run (echo, no model)',
    sendsTextOffDevice: false,
    async chat(messages) {
      const user = messages.filter((message) => message.role === 'user').at(-1);
      return { text: user?.content ?? '', model: 'echo', usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
    },
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      split: { type: 'string', default: 'dev' },
      final: { type: 'boolean', default: false },
      prompt: { type: 'string', default: LATEST_PROMPT_VERSION },
      level: { type: 'string', default: DEFAULT_SETTINGS.level },
      model: { type: 'string' },
      ids: { type: 'string' },
      limit: { type: 'string' },
      budget: { type: 'string', default: '0.50' },
      'dry-run': { type: 'boolean', default: false },
      out: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  const split = values.split as Split;
  if (!SPLITS.includes(split)) fail(`Unknown split "${values.split}". Use dev or test.`);
  if (split === 'test' && !values.final) {
    fail('The test split is held out for final results. Add --final if this is a final run.');
  }
  if (!isPromptVersion(values.prompt)) fail(`Unknown prompt "${values.prompt}". Known: ${PROMPT_VERSIONS.join(', ')}.`);
  const promptVersion = values.prompt;
  const level = values.level.toUpperCase() as Level;
  if (!LEVELS.includes(level)) fail(`Unknown level "${values.level}". Use A2, B1 or B2.`);
  const budget = Number(values.budget);
  if (!Number.isFinite(budget) || budget < 0) fail(`--budget must be a number of US dollars, like 0.50.`);

  let items = loadSplit(split);
  if (values.ids) {
    const wanted = new Set(values.ids.split(',').map((id) => id.trim()));
    items = items.filter((item) => wanted.has(item.id));
    if (items.length === 0) fail(`None of these ids are in the ${split} split: ${values.ids}`);
  }
  if (values.limit) items = items.slice(0, Math.max(1, Number(values.limit)));

  const dryRun = values['dry-run'];
  let model = 'echo';
  let provider: ChatProvider;
  if (dryRun) {
    provider = echoProvider();
  } else {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    model = (values.model ?? process.env.READDIAL_MODEL ?? '').trim();
    if (!apiKey) fail('OPENROUTER_API_KEY is not set. Copy .env.example to .env and put your OpenRouter key in it.');
    if (!model) fail('No model given. Set READDIAL_MODEL in .env or pass --model <id>.');
    provider = createOpenRouterProvider({ apiKey, model });
  }

  // Same guard as the extension; here the budget is per run and kept in memory.
  const guarded = withBudgetGuard(provider, {
    getLimits: () => ({ ...DEFAULT_SETTINGS.limits, monthlyBudgetUsd: budget }),
    store: createMemorySpendStore(),
  });

  console.log(
    `ReadDial eval · prompt ${promptVersion} · ${split} (${items.length} paragraphs) · level ${level} · ${dryRun ? 'dry run' : model}`,
  );

  const startedAt = new Date();
  const results: ItemResult[] = [];
  let stopped = false;
  for (const [index, item] of items.entries()) {
    const label = `[${String(index + 1).padStart(2)}/${items.length}] ${item.id}`;
    if (stopped) {
      results.push({ item, error: 'not run (stopped earlier)', ms: 0 });
      continue;
    }
    const start = Date.now();
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await simplifyParagraph(guarded, item.text, { level, language: 'nl', promptVersion });
        const ms = Date.now() - start;
        results.push({ item, output: result.text, checks: runChecks(item.text, result.text), model: result.model, usage: result.usage, ms });
        const cost = result.usage?.costUsd;
        console.log(`${label} ok  ${(ms / 1000).toFixed(1)} s${cost !== undefined ? `  $${formatUsd(cost)}` : ''}`);
        break;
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
        results.push({ item, error: message, ms: Date.now() - start });
        console.log(`${label} FAILED: ${message}`);
        // Budget, key or credit problems will not fix themselves: stop here.
        const kind = error instanceof ProviderError || error instanceof BudgetError ? error.kind : undefined;
        if (kind === 'budget' || kind === 'auth' || kind === 'credits' || kind === 'bad-request') stopped = true;
        break;
      }
    }
  }

  const report = renderReport({
    startedAt,
    durationMs: Date.now() - startedAt.getTime(),
    split,
    level,
    promptVersion,
    requestedModel: model,
    providerLabel: guarded.label,
    results,
  });

  const outDir = values.out ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'reports');
  mkdirSync(outDir, { recursive: true });
  // The model goes into the name, so reports from different models never mix up.
  const modelSlug = dryRun ? 'dry-run' : modelFileName(model);
  const base = `${localDate(startedAt)}-prompt-${promptVersion}-${split}-${level}-${modelSlug}`;
  let name = base;
  for (let n = 2; existsSync(join(outDir, `${name}.md`)); n++) name = `${base}-${n}`;
  const reportPath = join(outDir, `${name}.md`);
  writeFileSync(reportPath, report);
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify({ startedAt, split, level, promptVersion, model, results }, null, 2)}\n`);

  const failed = results.filter((r) => r.error).length;
  const cost = results.reduce((sum, r) => sum + (r.usage?.costUsd ?? 0), 0);
  console.log(`\nDone: ${results.length - failed} answered, ${failed} failed, cost $${formatUsd(cost)}.`);
  console.log(`Report: ${relative(process.cwd(), reportPath)}`);
  if (failed === results.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
