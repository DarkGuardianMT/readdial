// Turns the results of one eval run into a Markdown report.

import { formatUsd } from '../src/lib/budget/format';
import { describeLoss } from './meaning-loss';
import type { Usage } from '../src/lib/providers/types';
import type { ParagraphChecks } from './checks';
import type { EvalItem, EvalLanguage, Split } from './items';

export interface ItemResult {
  item: EvalItem;
  output?: string;
  error?: string;
  checks?: ParagraphChecks;
  model?: string;
  usage?: Usage;
  ms: number;
}

export interface RunInfo {
  startedAt: Date;
  durationMs: number;
  split: Split;
  level: string;
  promptVersion: string;
  requestedModel: string;
  providerLabel: string;
  /** The language of the paragraphs (default: nl). */
  language?: EvalLanguage;
  /** Extra rows for the table at the top. */
  facts?: [string, string][];
  results: ItemResult[];
}

const LANGUAGE_NAMES: Record<EvalLanguage, string> = { nl: 'Dutch', en: 'English' };

const SOURCES_NOTE: Record<EvalLanguage, string> = {
  nl: 'Paragraphs from Rijksoverheid.nl are CC0 1.0; paragraphs from Wikipedia are CC BY-SA 4.0 (see `eval/data/SOURCES.md`). Simplified versions of Wikipedia paragraphs are adaptations under the same license.',
  en: 'Paragraphs from GOV.UK are under the Open Government Licence v3.0; paragraphs from Wikinews are CC BY 4.0; paragraphs from Wikipedia are CC BY-SA 4.0 (see `eval/data/SOURCES.md`). Simplified versions are adaptations under the same licenses.',
};

const fixed = (n: number, digits = 1) => n.toFixed(digits);
const percent = (n: number) => `${Math.round(n * 100)}%`;
const average = (values: number[]) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);

function quote(text: string): string {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function localTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function numbersSummary(checks: ParagraphChecks): string {
  const { missing, added, score } = checks.numbers;
  if (checks.numbers.original.length === 0 && added.length === 0) return '2 (none)';
  const parts: string[] = [];
  if (missing.length > 0) parts.push(`missing ${missing.join(', ')}`);
  if (added.length > 0) parts.push(`new ${added.join(', ')}`);
  return parts.length === 0 ? `${score} (all kept)` : `${score} (${parts.join('; ')})`;
}

function countChange(before: number, after: number): string {
  return before === after ? String(after) : `**${before} → ${after}**`;
}

function notes(checks: ParagraphChecks, language: EvalLanguage): string[] {
  const list: string[] = [];
  if (!checks.language.looksExpected) list.push(`not recognised as ${LANGUAGE_NAMES[language]}`);
  list.push(...checks.format);
  if (checks.lengthRatio > 1.6) list.push(`much longer (${percent(checks.lengthRatio)})`);
  if (checks.lengthRatio < 0.5) list.push(`much shorter (${percent(checks.lengthRatio)})`);
  return list;
}

export function renderReport(run: RunInfo): string {
  const language = run.language ?? 'nl';
  const languageName = LANGUAGE_NAMES[language];
  const answered = run.results.filter((r) => r.checks !== undefined && r.output !== undefined);
  const failed = run.results.filter((r) => r.error !== undefined);
  const checks = answered.map((r) => r.checks as ParagraphChecks);
  const cost = run.results.reduce((sum, r) => sum + (r.usage?.costUsd ?? 0), 0);
  const reportedModels = [...new Set(answered.map((r) => r.model).filter(Boolean))];

  const numbersKept = checks.filter((c) => c.numbers.score === 2).length;
  const numbersDropped = answered.filter((r) => r.checks?.numbers.score === 1).map((r) => r.item.id);
  const numbersChanged = answered.filter((r) => r.checks?.numbers.score === 0).map((r) => r.item.id);
  const meaningFlags = answered.filter((r) => r.checks?.meaning.changed).map((r) => r.item.id);
  const notExpected = answered.filter((r) => !r.checks?.language.looksExpected).map((r) => r.item.id);
  const formatFlags = answered.filter((r) => (r.checks?.format.length ?? 0) > 0).map((r) => r.item.id);
  const ids = (list: string[]) => (list.length === 0 ? '' : ` (${list.join(', ')})`);

  const lines: string[] = [];
  lines.push(`# ${language === 'nl' ? '' : `${languageName} · `}Prompt ${run.promptVersion} · ${run.split} split · level ${run.level}`, '');
  lines.push('| | |', '| --- | --- |');
  lines.push(`| Date | ${localTimestamp(run.startedAt)} |`);
  lines.push(`| Provider | ${run.providerLabel} |`);
  lines.push(`| Model | \`${run.requestedModel}\`${reportedModels.length > 0 && reportedModels.join() !== run.requestedModel ? ` (answered as ${reportedModels.map((m) => `\`${m}\``).join(', ')})` : ''} |`);
  lines.push(`| Prompt | ${run.promptVersion} |`);
  lines.push(`| Level | ${run.level} |`);
  lines.push(`| Language | ${languageName} |`);
  lines.push(`| Split | ${run.split} (${run.results.length} paragraphs) |`);
  lines.push(`| Answered | ${answered.length} of ${run.results.length}${failed.length > 0 ? ` (${failed.length} failed)` : ''} |`);
  lines.push(`| Cost | $${formatUsd(cost)} |`);
  lines.push(`| Time | ${duration(run.durationMs)} |`);
  for (const [name, value] of run.facts ?? []) lines.push(`| ${name} | ${value} |`);
  lines.push('');

  lines.push('## Automatic summary', '');
  lines.push('These are hints from `eval/checks.ts`. A person decides the final scores (see `eval/CHECKLIST.md`).', '');
  lines.push(`- **Numbers (question 3):** ${numbersKept} all kept, ${numbersDropped.length} with a number left out${ids(numbersDropped)}, ${numbersChanged.length} with a new or changed number${ids(numbersChanged)}.`);
  lines.push(`- **Negation or condition count changed (question 4):** ${meaningFlags.length}${ids(meaningFlags)}. Read these closely.`);
  const lostFlags = answered.filter((r) => (r.checks?.meaning.lost ?? []).length > 0).map((r) => r.item.id);
  lines.push(`- **Meaning words lost (refined check, fewer false alarms):** ${lostFlags.length}${ids(lostFlags)}.`);
  lines.push(`- **Not recognised as ${languageName}:** ${notExpected.length}${ids(notExpected)}.`);
  lines.push(`- **Format problems** (introduction, Markdown, several paragraphs): ${formatFlags.length}${ids(formatFlags)}.`);
  if (checks.length > 0) {
    lines.push(`- **Words per sentence:** ${fixed(average(checks.map((c) => c.before.wordsPerSentence)))} → ${fixed(average(checks.map((c) => c.after.wordsPerSentence)))}.`);
    lines.push(`- **Letters per word:** ${fixed(average(checks.map((c) => c.before.lettersPerWord)), 2)} → ${fixed(average(checks.map((c) => c.after.lettersPerWord)), 2)}.`);
    lines.push(`- **Long words (13+ letters):** ${percent(average(checks.map((c) => c.before.longWordShare)))} → ${percent(average(checks.map((c) => c.after.longWordShare)))}.`);
    lines.push(`- **Length of the output:** on average ${percent(average(checks.map((c) => c.lengthRatio)))} of the original.`);
  }
  if (failed.length > 0) {
    const byError = new Map<string, string[]>();
    for (const r of failed) byError.set(r.error ?? 'no answer', [...(byError.get(r.error ?? 'no answer') ?? []), r.item.id]);
    for (const [error, failedIds] of byError) lines.push(`- **Failed (${failedIds.length}):** ${error} (${failedIds.join(', ')})`);
  }
  lines.push('');

  lines.push('## At a glance', '');
  lines.push('| ID | Tags | Words per sentence | Numbers (Q3 hint) | Negations | Conditions | Notes |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of run.results) {
    if (!r.checks) {
      lines.push(`| ${r.item.id} | ${r.item.tags.join(', ')} | | | | | failed: ${cell(r.error ?? 'no answer')} |`);
      continue;
    }
    const c = r.checks;
    lines.push(
      `| ${r.item.id} | ${r.item.tags.join(', ')} | ${fixed(c.before.wordsPerSentence)} → ${fixed(c.after.wordsPerSentence)} | ${cell(numbersSummary(c))} | ${countChange(c.meaning.negations.original, c.meaning.negations.output)} | ${countChange(c.meaning.conditions.original, c.meaning.conditions.output)} | ${cell(notes(c, language).join('; '))} |`,
    );
  }
  lines.push('');

  lines.push('## Manual scoring', '');
  lines.push('Fill in 0, 1 or 2 after reading each paragraph below. Q3 starts with the automatic hint; correct it if needed. A 0 on Q3 or Q4 is a meaning error.', '');
  lines.push(`| ID | Q1 easier | Q2 natural ${languageName} | Q3 numbers kept | Q4 negation/condition kept | Comment |`);
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const r of run.results) {
    lines.push(`| ${r.item.id} | | | ${r.checks ? `${r.checks.numbers.score}?` : ''} | | |`);
  }
  lines.push('| **Total** | | | | | Meaning errors: |', '');

  lines.push('## Paragraphs', '');
  for (const r of run.results) {
    lines.push(`### ${r.item.id} · ${r.item.tags.join(', ')}`, '');
    lines.push(`**Original** ([${r.item.source}](${r.item.source_url}), ${r.item.license})`, '');
    lines.push(quote(r.item.text), '');
    if (r.output === undefined || !r.checks) {
      lines.push(`**Failed:** ${r.error ?? 'no answer'}`, '');
      continue;
    }
    const c = r.checks;
    lines.push(`**Simplified** (${level(run)})`, '');
    lines.push(quote(r.output), '');
    lines.push(`- Words per sentence ${fixed(c.before.wordsPerSentence)} → ${fixed(c.after.wordsPerSentence)}; sentences ${c.before.sentences} → ${c.after.sentences}; length ${percent(c.lengthRatio)} of the original.`);
    lines.push(`- Numbers: ${numbersSummary(c)}. Original: ${c.numbers.original.join(', ') || 'none'}.`);
    const negWords = (counts: Record<string, number>) =>
      Object.entries(counts).map(([word, n]) => (n > 1 ? `${word} ×${n}` : word)).join(', ') || 'none';
    lines.push(`- Negations: ${c.meaning.negations.original} → ${c.meaning.negations.output} (${negWords(c.meaning.negations.originalWords)} → ${negWords(c.meaning.negations.outputWords)}). Conditions: ${c.meaning.conditions.original} → ${c.meaning.conditions.output}.${c.meaning.lost.length > 0 ? ` Lost: ${describeLoss(c.meaning.lost)}.` : ''}`);
    const n = notes(c, language);
    if (n.length > 0) lines.push(`- Notes: ${n.join('; ')}.`);
    lines.push('');
  }

  lines.push('---', '');
  lines.push(SOURCES_NOTE[language]);
  return `${lines.join('\n')}\n`;
}

function level(run: RunInfo): string {
  return `level ${run.level}`;
}
