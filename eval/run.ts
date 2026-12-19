// Runs a simplification prompt over an evaluation split and writes a
// Markdown report (plus the raw results as JSON) to ../reports/.
//
//   npm run eval -- --split dev
//   npm run eval -- --split dev --level A2 --model vendor/model-name
//   npm run eval -- --split test --final
//   npm run eval -- --language en --split dev
//   npm run eval -- --from-json ~/Downloads/readdial-local-eval.json
//
// The API key is read from OPENROUTER_API_KEY in repository/.env, which git
// ignores. Uses the same provider, spending guard and prompt code as the
// extension.

import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { formatUsd } from '../src/lib/budget/format';
import type { ChatProvider } from '../src/lib/providers/types';
import { DEFAULT_SETTINGS, LEVELS, type Level } from '../src/lib/settings/schema';
import { LATEST_PROMPT_VERSION, PROMPT_VERSIONS, isPromptVersion } from '../src/lib/simplify/prompts';
import { simplifyParagraph } from '../src/lib/simplify/simplify';
import { runChecks } from './checks';
import {
  createEvalProvider,
  defaultReportDir,
  fail,
  localDate,
  modelFileName,
  parseBudget,
  withRetries,
  writeReport,
} from './common';
import { EVAL_LANGUAGES, SPLITS, loadSplit, type EvalLanguage, type Split } from './data';
import { writeLocalReports } from './local-report';
import { renderReport, type ItemResult } from './report';

const HELP = `Usage: npm run eval -- [options]

  --language nl|en   Language of the paragraphs (default: nl; en reads eval/data/en-*.jsonl)
  --split dev|test   Which paragraphs to use (default: dev)
  --final            Required with --split test: the test split is only for final results
  --prompt v1        Prompt version (default: ${LATEST_PROMPT_VERSION}; known: ${PROMPT_VERSIONS.join(', ')})
  --level A2|B1|B2   Target level (default: B1)
  --model <id>       OpenRouter model id (default: READDIAL_MODEL from .env)
  --ids a,b          Only these paragraph ids
  --limit <n>        Only the first n paragraphs
  --budget <usd>     Stop when this run has cost this much (default: 0.50)
  --dry-run          No model: echo each paragraph back, to test the pipeline
  --from-json <file> No requests: write the reports for a file saved by the eval page
                     (local models, see eval/README.md)
  --out <dir>        Where to write the report (default: ../reports)
  --help             Show this help`;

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
      language: { type: 'string', default: 'nl' },
      split: { type: 'string', default: 'dev' },
      final: { type: 'boolean', default: false },
      prompt: { type: 'string', default: LATEST_PROMPT_VERSION },
      level: { type: 'string', default: DEFAULT_SETTINGS.levels.nl },
      model: { type: 'string' },
      ids: { type: 'string' },
      limit: { type: 'string' },
      budget: { type: 'string', default: '0.50' },
      'dry-run': { type: 'boolean', default: false },
      'from-json': { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  if (values['from-json']) {
    for (const path of writeLocalReports(values['from-json'], values.out ?? defaultReportDir())) {
      console.log(`Report: ${relative(process.cwd(), path)}`);
    }
    return;
  }

  const language = values.language as EvalLanguage;
  if (!EVAL_LANGUAGES.includes(language)) fail(`Unknown language "${values.language}". Use ${EVAL_LANGUAGES.join(' or ')}.`);
  const split = values.split as Split;
  if (!SPLITS.includes(split)) fail(`Unknown split "${values.split}". Use dev or test.`);
  if (split === 'test' && !values.final) {
    fail('The test split is held out for final results. Add --final if this is a final run.');
  }
  if (!isPromptVersion(values.prompt)) fail(`Unknown prompt "${values.prompt}". Known: ${PROMPT_VERSIONS.join(', ')}.`);
  const promptVersion = values.prompt;
  const level = values.level.toUpperCase() as Level;
  if (!LEVELS.includes(level)) fail(`Unknown level "${values.level}". Use A2, B1 or B2.`);
  const budget = parseBudget(values.budget);

  let items = loadSplit(split, language);
  if (values.ids) {
    const wanted = new Set(values.ids.split(',').map((id) => id.trim()));
    items = items.filter((item) => wanted.has(item.id));
    if (items.length === 0) fail(`None of these ids are in the ${split} split: ${values.ids}`);
  }
  if (values.limit) items = items.slice(0, Math.max(1, Number(values.limit)));

  const dryRun = values['dry-run'];
  const { provider: guarded, model } = createEvalProvider(values.model, budget, dryRun ? echoProvider() : null);

  console.log(
    `ReadDial eval · ${language} · prompt ${promptVersion} · ${split} (${items.length} paragraphs) · level ${level} · ${dryRun ? 'dry run' : model}`,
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
    const attempt = await withRetries(label, () => simplifyParagraph(guarded, item.text, { level, language, promptVersion }));
    const ms = Date.now() - start;
    if (attempt.ok) {
      const result = attempt.value;
      results.push({ item, output: result.text, checks: runChecks(item.text, result.text, language), model: result.model, usage: result.usage, ms });
      const cost = result.usage?.costUsd;
      console.log(`${label} ok  ${(ms / 1000).toFixed(1)} s${cost !== undefined ? `  $${formatUsd(cost)}` : ''}`);
    } else {
      results.push({ item, error: attempt.message, ms });
      console.log(`${label} FAILED: ${attempt.message}`);
      if (attempt.stopRun) stopped = true;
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
    language,
    results,
  });

  // The model goes into the name, so reports from different models never mix up;
  // other languages than Dutch get a prefix ("en-prompt-v4-…").
  const modelSlug = dryRun ? 'dry-run' : modelFileName(model);
  const reportPath = writeReport(
    values.out ?? defaultReportDir(),
    `${localDate(startedAt)}-${language === 'nl' ? '' : `${language}-`}prompt-${promptVersion}-${split}-${level}-${modelSlug}`,
    report,
    { startedAt, language, split, level, promptVersion, model, results },
  );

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
