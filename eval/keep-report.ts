// Report for the "keep the rule sentences" comparison: a summary per round and
// both answers under every original, to read by hand.

import type { EvalItem } from './items';
import { openShare, splitParts } from './keep-rules';
import type { KeepAnswer, KeepPair, KeepRunFile } from './keep-run';
import { median } from './median';

const seconds = (ms: number | undefined) => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)} s`);
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** The time that 95% of the answers stay within (nearest rank). */
export function p95(values: number[]): number | undefined {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

const quote = (text: string) => text.split('\n').map((line) => `> ${line}`.trimEnd());

/** The answer as a quote, with the kept sentences in bold. */
function shown(answer: KeepAnswer): string[] {
  if (answer.output === undefined) return [`> **error:** ${answer.error ?? 'no answer'}`];
  if (!answer.parts) return quote(answer.output);
  return answer.parts.flatMap((part) => quote(part.kept ? `**${part.text}**` : part.text));
}

function summary(pairs: KeepPair[]): string[] {
  const lines = [
    '| Level, round | Way | Errors | Asked twice | Time (median) | Time (p95) |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  const rounds = [...new Set(pairs.map((pair) => `${pair.level}, ${pair.round}`))];
  for (const name of rounds) {
    const round = pairs.filter((pair) => `${pair.level}, ${pair.round}` === name);
    const ways: [string, KeepAnswer[]][] = [
      ['plain', round.map((pair) => pair.plain)],
      ['rules kept', round.map((pair) => pair.keep ?? pair.plain)],
    ];
    for (const [way, answers] of ways) {
      const times = answers.map((answer) => answer.ms);
      lines.push(
        `| ${name} | ${way} | ${answers.filter((answer) => answer.error).length} | ${answers.filter((answer) => answer.askedAgain).length} | ${seconds(median(times))} | ${seconds(p95(times))} |`,
      );
    }
  }
  return lines;
}

export function renderKeepReport(file: KeepRunFile, items: EvalItem[]): string {
  const lines = [`# Keeping rule sentences as they are · local prompt ${file.promptVersion}`, ''];
  lines.push(
    'Plain: the model rewrites the whole paragraph. Rules kept: code keeps the sentences that carry a rule (bold below) and the model rewrites only the rest, with the same prompt.',
    'A paragraph without a rule sentence has one answer, which counts for both ways. Read every answer by hand; the first B1 round is the result.',
    '',
    `Graphics card: ${file.gpu} · Browser: ${/Chrome\/\d+/.exec(file.userAgent)?.[0] ?? file.userAgent}`,
    '',
  );
  for (const run of file.runs) {
    const asked = items.filter((item) => run.pairs.some((pair) => pair.id === item.id));
    const touched = asked.filter((item) => splitParts(item.text).some((part) => part.kept));
    lines.push(`## ${run.label}`, '', ...summary(run.pairs), '');
    lines.push(
      `Words the model may still change: ${percent(openShare(asked.map((item) => item.text)))} of all ${asked.length} paragraphs, ${percent(openShare(touched.map((item) => item.text)))} of the ${touched.length} with a rule sentence.`,
      '',
    );
    for (const pair of run.pairs) {
      const item = items.find((candidate) => candidate.id === pair.id);
      if (!item || item.text !== pair.input) {
        throw new Error(`${pair.id}: the evaluation data has changed since this run. Run the eval page again.`);
      }
    }
    for (const item of asked) {
      lines.push(`### ${item.id} · ${percent(openShare([item.text]))} open`, '', 'Original:', '', ...quote(item.text), '');
      for (const pair of run.pairs.filter((candidate) => candidate.id === item.id)) {
        lines.push(`${pair.level}, round ${pair.round} · plain (${seconds(pair.plain.ms)}):`, '', ...shown(pair.plain), '');
        if (pair.keep) {
          lines.push(`${pair.level}, round ${pair.round} · rules kept (${seconds(pair.keep.ms)}):`, '', ...shown(pair.keep), '');
        }
      }
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
