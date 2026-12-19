// Runs the phrase help prompt over eval/data/phrases-dev.jsonl (or
// en-phrases-dev.jsonl with --language en) and writes a
// Markdown report (plus the raw results as JSON) to ../reports/.
//
//   npm run eval:phrases
//   npm run eval:phrases -- --model vendor/model-name --help-language en
//   npm run eval:phrases -- --set names --click
//
// Automatic checks: did the model send a usable phrase list, and did it mark
// every expected phrase (all pieces of a split verb)? Whether the meaning is
// right is for a person to judge: the report has a table for that.

import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { formatUsd } from '../src/lib/budget/format';
import { analyzePhrases } from '../src/lib/phrases/analyze';
import { findParts, tokenize } from '../src/lib/phrases/locate';
import {
  LATEST_PHRASE_PROMPT_VERSION,
  PHRASE_PROMPT_VERSIONS,
  isPhrasePromptVersion,
} from '../src/lib/phrases/prompts';
import type { ChatProvider } from '../src/lib/providers/types';
import { DEFAULT_SETTINGS, HELP_LANGUAGES, LEVELS, type HelpLanguage, type Level } from '../src/lib/settings/schema';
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
import { EVAL_LANGUAGES, loadPhraseItems, type EvalLanguage, type PhraseItem } from './data';
import { checkExpected, renderPhraseReport, type PhraseRun } from './phrase-report';

const HELP = `Usage: npm run eval:phrases -- [options]

  --prompt v1              Prompt version (default: ${LATEST_PHRASE_PROMPT_VERSION}; known: ${PHRASE_PROMPT_VERSIONS.join(', ')})
  --language nl|en         Language of the sentences (default: nl)
  --level A2|B1|B2         Reader level (default: B1)
  --help-language tr|en    Language of the meanings (default: tr)
  --model <id>             OpenRouter model id (default: READDIAL_MODEL from .env)
  --click                  "Click" the first word of each expected phrase, one request per click,
                           as the side panel does with a cloud model
  --set phrases|names      The sentences (default: phrases); "names" has names to click (use with --click)
  --ids a,b                Only these sentence ids
  --budget <usd>           Stop when this run has cost this much (default: 0.10)
  --dry-run                No model: answer with the expected phrases, to test the pipeline
  --out <dir>              Where to write the report (default: ../reports)
  --help                   Show this help`;

/** Answers with the expected phrases, so the whole pipeline can be tested for free. */
function dryRunProvider(items: PhraseItem[]): ChatProvider {
  return {
    id: 'dry-run',
    label: 'Dry run (expected phrases, no model)',
    sendsTextOffDevice: false,
    async chat(messages) {
      const text = messages.find((message) => message.role === 'user')?.content ?? '';
      // "includes": since prompt v2 the text comes after a page-text marker.
      const item = items.find((candidate) => text.includes(candidate.text));
      const phrases = (item?.expected ?? []).map((e) => ({ parts: e.parts, lemma: e.lemma, meaning: e.meaning_tr, explanation: '' }));
      return { text: JSON.stringify({ phrases }), model: 'expected', usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
    },
  };
}

/** Where the first word of an expected phrase starts in the sentence. */
function clickedOffset(text: string, parts: string[]): number {
  const tokens = tokenize(text);
  const words = findParts(tokens, parts)?.flat();
  const first = words?.[0];
  if (first === undefined) fail(`Expected parts ${JSON.stringify(parts)} are not in "${text}".`);
  return (tokens[first] as { start: number }).start;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      prompt: { type: 'string', default: LATEST_PHRASE_PROMPT_VERSION },
      language: { type: 'string', default: 'nl' },
      level: { type: 'string', default: DEFAULT_SETTINGS.levels.nl },
      'help-language': { type: 'string', default: 'tr' },
      model: { type: 'string' },
      ids: { type: 'string' },
      click: { type: 'boolean', default: false },
      set: { type: 'string', default: 'phrases' },
      budget: { type: 'string', default: '0.10' },
      'dry-run': { type: 'boolean', default: false },
      out: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }

  if (!isPhrasePromptVersion(values.prompt)) fail(`Unknown prompt "${values.prompt}". Known: ${PHRASE_PROMPT_VERSIONS.join(', ')}.`);
  const promptVersion = values.prompt;
  const level = values.level.toUpperCase() as Level;
  if (!LEVELS.includes(level)) fail(`Unknown level "${values.level}". Use A2, B1 or B2.`);
  const helpLanguage = values['help-language'] as HelpLanguage;
  if (!HELP_LANGUAGES.some((lang) => lang.code === helpLanguage)) fail(`Unknown help language "${helpLanguage}". Use tr or en.`);
  const language = values.language as EvalLanguage;
  if (!EVAL_LANGUAGES.includes(language)) fail(`Unknown language "${values.language}". Use ${EVAL_LANGUAGES.join(' or ')}.`);
  const budget = parseBudget(values.budget);

  if (values.set !== 'phrases' && values.set !== 'names') fail(`Unknown set "${values.set}". Use phrases or names.`);
  const set = values.set;
  const click = values.click;
  let items = loadPhraseItems(language, set);
  if (values.ids) {
    const wanted = new Set(values.ids.split(',').map((id) => id.trim()));
    items = items.filter((item) => wanted.has(item.id));
    if (items.length === 0) fail(`None of these ids are in the ${language} phrase set: ${values.ids}`);
  }

  const dryRun = values['dry-run'];
  const { provider, model } = createEvalProvider(values.model, budget, dryRun ? dryRunProvider(items) : null);
  console.log(`ReadDial phrase eval · ${language} · prompt ${promptVersion} · ${items.length} sentences · level ${level} · ${helpLanguage} · ${dryRun ? 'dry run' : model}`);

  const startedAt = new Date();
  const runs: PhraseRun[] = [];
  let stopped = false;
  // With --click, one run per expected phrase: its first word is clicked.
  const tasks = click
    ? items.flatMap((item) =>
        item.expected.map((expected, k) => ({
          item: { ...item, id: item.expected.length > 1 ? `${item.id}.${k + 1}` : item.id, expected: [expected] },
          focus: clickedOffset(item.text, expected.parts),
        })),
      )
    : items.map((item) => ({ item, focus: undefined }));
  for (const [index, { item, focus }] of tasks.entries()) {
    const label = `[${String(index + 1).padStart(2)}/${tasks.length}] ${item.id}`;
    if (stopped) {
      runs.push({ item, error: 'not run (stopped earlier)', ms: 0 });
      continue;
    }
    const start = Date.now();
    const attempt = await withRetries(label, () =>
      analyzePhrases(provider, item.text, { level, language, helpLanguage, promptVersion, focus }),
    );
    const ms = Date.now() - start;
    if (attempt.ok) {
      const result = attempt.value;
      const expected = checkExpected(item, result.phrases);
      runs.push({ item, phrases: result.phrases, dropped: result.dropped, expected, model: result.model, usage: result.usage, ms });
      const cost = result.usage?.costUsd;
      const hits = expected.filter((check) => check.match).length;
      console.log(
        `${label} ok  ${hits}/${expected.length} expected  ${result.phrases.length} marked  ${(ms / 1000).toFixed(1)} s${cost !== undefined ? `  $${formatUsd(cost)}` : ''}`,
      );
    } else {
      runs.push({ item, error: attempt.message, ms });
      console.log(`${label} FAILED: ${attempt.message}`);
      if (attempt.stopRun) stopped = true;
    }
  }

  const report = renderPhraseReport({
    startedAt,
    durationMs: Date.now() - startedAt.getTime(),
    level,
    helpLanguage,
    promptVersion,
    language,
    requestedModel: dryRun ? 'dry run' : model,
    providerLabel: provider.label,
    facts: [
      ['Sentences', set === 'names' ? 'phrases-names-dev (names)' : 'phrases-dev'],
      ['Clicked', click ? 'the first word of each expected phrase, one request per click' : 'nothing (whole sentence)'],
    ],
    runs,
  });
  const modelSlug = dryRun ? 'dry-run' : modelFileName(model);
  const reportPath = writeReport(
    values.out ?? defaultReportDir(),
    `${localDate(startedAt)}-${language === 'nl' ? '' : `${language}-`}${set === 'names' ? 'names' : 'phrases'}${click ? '-click' : ''}-${promptVersion}-${level}-${helpLanguage}-${modelSlug}`,
    report,
    { startedAt, language, level, helpLanguage, promptVersion, model, set, click, runs },
  );

  const failed = runs.filter((run) => run.error).length;
  const cost = runs.reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0);
  const found = runs.flatMap((run) => run.expected ?? []).filter((check) => check.match).length;
  const expectedTotal = runs.reduce((sum, run) => sum + run.item.expected.length, 0);
  console.log(`\nDone: ${runs.length - failed} answered, ${failed} failed, ${found}/${expectedTotal} expected phrases marked, cost $${formatUsd(cost)}.`);
  console.log(`Report: ${relative(process.cwd(), reportPath)}`);
  if (failed === runs.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
