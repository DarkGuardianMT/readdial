// Report for the clicked-word comparison: one table per local model, a row per
// clicked phrase and way, with empty columns to score by hand.

import { phraseLabel, tokenize, findParts } from '../src/lib/phrases/locate';
import { CLICKED_WAYS, type ClickedWay } from '../src/lib/phrases/clicked';
import type { ClickedAnswer, ClickedModelRun, ClickedRunFile } from './clicked-run';
import type { PhraseItem } from './items';
import { median } from './median';

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const seconds = (ms: number | undefined) => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)} s`);

export const WAY_LABELS: Record<ClickedWay, string> = {
  model: 'Model writes Turkish (today)',
  english: 'Model writes English, Chrome translates',
  hint: "Model gets Chrome's sentence translation",
  combined: 'Combined: English + Chrome, model picks when they disagree',
};

/** True when the answer marked every word of the expected phrase. */
function marked(item: PhraseItem, answer: ClickedAnswer): boolean {
  const phrase = answer.result?.phrase;
  const expected = item.expected[answer.expected];
  if (!phrase || !expected) return false;
  const words = findParts(tokenize(item.text), expected.parts)?.flat() ?? [];
  return words.length > 0 && words.every((word) => phrase.tokens.includes(word));
}

function summary(run: ClickedModelRun, items: PhraseItem[]): string[] {
  const lines = ['| Way | Phrase marked | Errors | Time per click (median) | More than one model request |', '| --- | --- | --- | --- | --- |'];
  for (const way of CLICKED_WAYS) {
    const answers = run.answers.filter((answer) => answer.way === way);
    const markedCount = answers.filter((answer) => {
      const item = items.find((candidate) => candidate.id === answer.id);
      return item ? marked(item, answer) : false;
    }).length;
    const errors = answers.filter((answer) => answer.error).length;
    const twice = answers.filter((answer) => (answer.result?.requests ?? 0) >= 2).length;
    lines.push(
      `| ${WAY_LABELS[way]} | ${markedCount}/${answers.length} | ${errors} | ${seconds(median(answers.map((answer) => answer.ms)))} | ${way === 'combined' ? `${twice}/${answers.length}` : '–'} |`,
    );
  }
  return lines;
}

export function renderClickedReport(file: ClickedRunFile, items: PhraseItem[]): string {
  const lines = [`# Phrase help for a clicked word: four ways · nl → ${file.helpLanguage} · ${file.level}`, ''];
  lines.push(
    'Each expected phrase of the phrase sentences was "clicked" on its first word and asked once per way.',
    "Score by hand: 2 = right for this sentence, 1 = roughly right or too vague, 0 = wrong, missing or in the wrong language. Meaning and explanation are scored apart; a phrase that was not marked scores 0.",
    '',
    `Graphics card: ${file.gpu} · Browser: ${/Chrome\/\d+/.exec(file.userAgent)?.[0] ?? file.userAgent}`,
    '',
  );
  for (const run of file.runs) {
    lines.push(`## ${run.label}`, '', ...summary(run, items), '');
    lines.push('| ID | Clicked | Expected | Way | Marked | Meaning | Explanation | Steps | Time | Meaning (0/1/2) | Explanation (0/1/2) |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const answer of run.answers) {
      const item = items.find((candidate) => candidate.id === answer.id);
      if (!item || item.text !== answer.input) {
        throw new Error(`${answer.id}: the evaluation data has changed since this run. Run the eval page again.`);
      }
      const expected = item.expected[answer.expected];
      const phrase = answer.result?.phrase;
      const steps = answer.result?.steps ?? {};
      const notes = [
        steps.model && `model: ${steps.model.meaning}`,
        steps.candidate !== undefined && `candidate: ${steps.candidate}`,
        steps.agreed !== undefined && (steps.agreed ? 'agreed' : 'disagreed'),
        steps.picked !== undefined && `picked: ${steps.picked || '(unusable)'}`,
        steps.splitVerb !== undefined && `split verb: ${steps.splitVerb}`,
      ].filter(Boolean);
      lines.push(
        [
          '',
          answer.id,
          cell(answer.word),
          cell(expected ? `${expected.lemma}: ${expected.meaning_tr}` : '?'),
          answer.way,
          answer.error ? `**error:** ${cell(answer.error)}` : phrase ? `${marked(item, answer) ? '' : '**wrong:** '}${cell(phraseLabel(item.text, phrase.spans))}` : '**none**',
          cell(phrase?.meaning ?? '–'),
          cell(phrase?.explanation ?? '–'),
          cell(notes.join('; ')),
          seconds(answer.ms),
          '',
          '',
          '',
        ].join(' | ').trim(),
      );
    }
    lines.push('');
  }
  lines.push('## Sentences and Chrome translations', '');
  for (const item of items) {
    const translation = file.runs
      .flatMap((run) => run.answers)
      .find((answer) => answer.id === item.id && answer.result?.steps.sentenceTranslation)?.result?.steps.sentenceTranslation;
    lines.push(`- **${item.id}** ${item.text}  `, `  ${translation ?? '–'}`);
  }
  return `${lines.join('\n')}\n`;
}
