// Runs the phrase help prompt over eval/data/phrases-dev.jsonl and writes a
// Markdown report (plus the raw results as JSON) to ../reports/.
//
//   npm run eval:phrases
//   npm run eval:phrases -- --model vendor/model-name --help-language en
//
// Automatic checks: did the model send a usable phrase list, and did it mark
// every expected phrase (all pieces of a split verb)? Whether the meaning is
// right is for a person to judge: the report has a table for that.

import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { formatUsd } from '../src/lib/budget/format';
import { analyzePhrases, type LocatedPhrase } from '../src/lib/phrases/analyze';
import { findParts, phraseLabel, tokenize } from '../src/lib/phrases/locate';
import {
  LATEST_PHRASE_PROMPT_VERSION,
  PHRASE_PROMPT_VERSIONS,
  isPhrasePromptVersion,
  type PhrasePromptVersion,
} from '../src/lib/phrases/prompts';
import type { ChatProvider, Usage } from '../src/lib/providers/types';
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
import { loadPhraseItems, type PhraseItem } from './data';

const HELP = `Usage: npm run eval:phrases -- [options]

  --prompt v1              Prompt version (default: ${LATEST_PHRASE_PROMPT_VERSION}; known: ${PHRASE_PROMPT_VERSIONS.join(', ')})
  --level A2|B1|B2         Reader level (default: B1)
  --help-language tr|en    Language of the meanings (default: tr)
  --model <id>             OpenRouter model id (default: READDIAL_MODEL from .env)
  --ids a,b                Only these sentence ids
  --budget <usd>           Stop when this run has cost this much (default: 0.10)
  --dry-run                No model: answer with the expected phrases, to test the pipeline
  --out <dir>              Where to write the report (default: ../reports)
  --help                   Show this help`;

interface ExpectedCheck {
  lemma: string;
  meaning_tr: string;
  /** The model's phrase that covers all expected words, if any. */
  match?: LocatedPhrase;
}

interface PhraseRun {
  item: PhraseItem;
  phrases?: LocatedPhrase[];
  dropped?: number;
  expected?: ExpectedCheck[];
  model?: string;
  usage?: Usage;
  error?: string;
  ms: number;
}

/** Answers with the expected phrases, so the whole pipeline can be tested for free. */
function dryRunProvider(items: PhraseItem[]): ChatProvider {
  return {
    id: 'dry-run',
    label: 'Dry run (expected phrases, no model)',
    sendsTextOffDevice: false,
    async chat(messages) {
      const text = messages.find((message) => message.role === 'user')?.content ?? '';
      const item = items.find((candidate) => text.startsWith(candidate.text));
      const phrases = (item?.expected ?? []).map((e) => ({ parts: e.parts, lemma: e.lemma, meaning: e.meaning_tr, explanation: '' }));
      return { text: JSON.stringify({ phrases }), model: 'expected', usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
    },
  };
}

/** For each expected phrase: the model phrase that covers all of its words. */
export function checkExpected(item: PhraseItem, phrases: LocatedPhrase[]): ExpectedCheck[] {
  const tokens = tokenize(item.text);
  return item.expected.map((expected) => {
    const words = findParts(tokens, expected.parts)?.flat();
    if (!words) throw new Error(`${item.id}: expected parts ${JSON.stringify(expected.parts)} are not in the sentence.`);
    const match = phrases.find((phrase) => words.every((word) => phrase.tokens.includes(word)));
    return { lemma: expected.lemma, meaning_tr: expected.meaning_tr, match };
  });
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function shown(text: string, phrase: LocatedPhrase): string {
  return phraseLabel(text, phrase.spans);
}

interface ReportInfo {
  startedAt: Date;
  durationMs: number;
  level: Level;
  helpLanguage: HelpLanguage;
  promptVersion: PhrasePromptVersion;
  requestedModel: string;
  providerLabel: string;
  runs: PhraseRun[];
}

function renderPhraseReport(info: ReportInfo): string {
  const { runs } = info;
  const answered = runs.filter((run) => run.phrases);
  const checks = answered.flatMap((run) => run.expected ?? []);
  const expectedTotal = runs.reduce((sum, run) => sum + run.item.expected.length, 0);
  const found = checks.filter((check) => check.match).length;
  const phraseCount = answered.reduce((sum, run) => sum + (run.phrases?.length ?? 0), 0);
  const dropped = answered.reduce((sum, run) => sum + (run.dropped ?? 0), 0);
  const cost = runs.reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0);
  const models = [...new Set(answered.map((run) => run.model).filter(Boolean))];

  const lines: string[] = [];
  lines.push(`# Phrase help eval · prompt ${info.promptVersion} · level ${info.level} · ${info.requestedModel}`, '');
  lines.push('| | |', '| --- | --- |');
  lines.push(`| Date | ${info.startedAt.toISOString()} |`);
  lines.push(`| Data | eval/data/phrases-dev.jsonl (${runs.length} sentences, ${expectedTotal} expected phrases) |`);
  lines.push(`| Provider | ${info.providerLabel} |`);
  lines.push(`| Model answering | ${models.join(', ') || '–'} |`);
  lines.push(`| Help language | ${info.helpLanguage} |`);
  lines.push(`| Time | ${(info.durationMs / 1000).toFixed(0)} s |`);
  lines.push(`| Cost | $${formatUsd(cost)} |`, '');

  lines.push('## Automatic summary', '');
  lines.push(`- Usable phrase lists: ${answered.length} of ${runs.length}.`);
  lines.push(`- Expected phrases marked with all their words: **${found} of ${expectedTotal}**.`);
  lines.push(`- Phrases marked in all: ${phraseCount} (${answered.length ? (phraseCount / answered.length).toFixed(1) : '0'} per sentence).`);
  lines.push(`- Phrases the model named that are not in the text (left out): ${dropped}.`);
  const failed = runs.filter((run) => run.error);
  if (failed.length > 0) {
    lines.push('', '**Failed:**', '');
    for (const run of failed) lines.push(`- ${run.item.id}: ${run.error}`);
  }
  lines.push('');

  lines.push('## Manual scoring', '');
  lines.push('Is the meaning right for this sentence? 2 = right, 1 = roughly right or too vague, 0 = wrong or missing.', '');
  lines.push('| ID | Expected | Model marked | Model meaning | Meaning (0/1/2) | Comment |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const run of runs) {
    const rows: ExpectedCheck[] = run.expected ?? run.item.expected.map((e) => ({ lemma: e.lemma, meaning_tr: e.meaning_tr }));
    for (const check of rows) {
      const match = check.match;
      lines.push(
        `| ${run.item.id} | ${cell(check.lemma)}: ${cell(check.meaning_tr)} | ${match ? cell(`${shown(run.item.text, match)} (${match.lemma})`) : '**not marked**'} | ${match ? cell(match.meaning) : '–'} | ${match ? '' : '0'} | |`,
      );
    }
  }
  lines.push('');

  lines.push('## Sentences', '');
  for (const run of runs) {
    lines.push(`### ${run.item.id} · from ${run.item.source_id}`, '', `> ${run.item.text}`, '');
    if (run.error) {
      lines.push(`Error: ${run.error}`, '');
      continue;
    }
    for (const phrase of run.phrases ?? []) {
      lines.push(`- **${cell(shown(run.item.text, phrase))}** (${cell(phrase.lemma)}): ${cell(phrase.meaning)}. ${cell(phrase.explanation)}`);
    }
    lines.push('');
  }

  lines.push('---', '');
  lines.push('Sentences from Rijksoverheid.nl are CC0 1.0; sentences from Wikipedia are CC BY-SA 4.0 (see `eval/data/SOURCES.md`).');
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      prompt: { type: 'string', default: LATEST_PHRASE_PROMPT_VERSION },
      level: { type: 'string', default: DEFAULT_SETTINGS.level },
      'help-language': { type: 'string', default: 'tr' },
      model: { type: 'string' },
      ids: { type: 'string' },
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
  const budget = parseBudget(values.budget);

  let items = loadPhraseItems();
  if (values.ids) {
    const wanted = new Set(values.ids.split(',').map((id) => id.trim()));
    items = items.filter((item) => wanted.has(item.id));
    if (items.length === 0) fail(`None of these ids are in phrases-dev.jsonl: ${values.ids}`);
  }

  const dryRun = values['dry-run'];
  const { provider, model } = createEvalProvider(values.model, budget, dryRun ? dryRunProvider(items) : null);
  console.log(`ReadDial phrase eval · prompt ${promptVersion} · ${items.length} sentences · level ${level} · ${helpLanguage} · ${dryRun ? 'dry run' : model}`);

  const startedAt = new Date();
  const runs: PhraseRun[] = [];
  let stopped = false;
  for (const [index, item] of items.entries()) {
    const label = `[${String(index + 1).padStart(2)}/${items.length}] ${item.id}`;
    if (stopped) {
      runs.push({ item, error: 'not run (stopped earlier)', ms: 0 });
      continue;
    }
    const start = Date.now();
    const attempt = await withRetries(label, () =>
      analyzePhrases(provider, item.text, { level, language: 'nl', helpLanguage, promptVersion }),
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
    requestedModel: dryRun ? 'dry run' : model,
    providerLabel: provider.label,
    runs,
  });
  const modelSlug = dryRun ? 'dry-run' : modelFileName(model);
  const reportPath = writeReport(
    values.out ?? defaultReportDir(),
    `${localDate(startedAt)}-phrases-${promptVersion}-${level}-${helpLanguage}-${modelSlug}`,
    report,
    { startedAt, level, helpLanguage, promptVersion, model, runs },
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
