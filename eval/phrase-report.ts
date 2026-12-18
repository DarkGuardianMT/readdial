// Checks phrase help answers against the expected phrases and turns the
// results of one run into a Markdown report.

import { formatUsd } from '../src/lib/budget/format';
import type { LocatedPhrase } from '../src/lib/phrases/analyze';
import { findParts, phraseLabel, tokenize } from '../src/lib/phrases/locate';
import type { PhrasePromptVersion } from '../src/lib/phrases/prompts';
import type { Usage } from '../src/lib/providers/types';
import type { HelpLanguage, Level } from '../src/lib/settings/schema';
import type { EvalLanguage, PhraseItem } from './items';

export interface ExpectedCheck {
  lemma: string;
  meaning_tr: string;
  /** The model's phrase that covers all expected words, if any. */
  match?: LocatedPhrase;
}

export interface PhraseRun {
  item: PhraseItem;
  phrases?: LocatedPhrase[];
  dropped?: number;
  expected?: ExpectedCheck[];
  model?: string;
  usage?: Usage;
  error?: string;
  ms: number;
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

export interface PhraseReportInfo {
  startedAt: Date;
  durationMs: number;
  level: Level;
  helpLanguage: HelpLanguage;
  promptVersion: PhrasePromptVersion;
  /** The language of the sentences (default: nl). */
  language?: EvalLanguage;
  requestedModel: string;
  providerLabel: string;
  /** Extra rows for the table at the top. */
  facts?: [string, string][];
  runs: PhraseRun[];
}

export function renderPhraseReport(info: PhraseReportInfo): string {
  const { runs } = info;
  const language = info.language ?? 'nl';
  const dataFile = language === 'nl' ? 'phrases-dev.jsonl' : `${language}-phrases-dev.jsonl`;
  const answered = runs.filter((run) => run.phrases);
  const checks = answered.flatMap((run) => run.expected ?? []);
  const expectedTotal = runs.reduce((sum, run) => sum + run.item.expected.length, 0);
  const found = checks.filter((check) => check.match).length;
  const phraseCount = answered.reduce((sum, run) => sum + (run.phrases?.length ?? 0), 0);
  const dropped = answered.reduce((sum, run) => sum + (run.dropped ?? 0), 0);
  const cost = runs.reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0);
  const models = [...new Set(answered.map((run) => run.model).filter(Boolean))];

  const lines: string[] = [];
  lines.push(`# ${language === 'nl' ? '' : 'English · '}Phrase help eval · prompt ${info.promptVersion} · level ${info.level} · ${info.requestedModel}`, '');
  lines.push('| | |', '| --- | --- |');
  lines.push(`| Date | ${info.startedAt.toISOString()} |`);
  lines.push(`| Data | eval/data/${dataFile} (${runs.length} sentences, ${expectedTotal} expected phrases) |`);
  lines.push(`| Provider | ${info.providerLabel} |`);
  lines.push(`| Model answering | ${models.join(', ') || '–'} |`);
  lines.push(`| Help language | ${info.helpLanguage} |`);
  lines.push(`| Time | ${(info.durationMs / 1000).toFixed(0)} s |`);
  lines.push(`| Cost | $${formatUsd(cost)} |`);
  for (const [name, value] of info.facts ?? []) lines.push(`| ${name} | ${value} |`);
  lines.push('');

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
  lines.push(
    language === 'en'
      ? 'Sentences from GOV.UK are under the Open Government Licence v3.0; sentences from Wikinews are CC BY 4.0; sentences from Wikipedia are CC BY-SA 4.0 (see `eval/data/SOURCES.md`).'
      : 'Sentences from Rijksoverheid.nl are CC0 1.0; sentences from Wikipedia are CC BY-SA 4.0 (see `eval/data/SOURCES.md`).',
  );
  return `${lines.join('\n')}\n`;
}
