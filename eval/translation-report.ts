// Report for Chrome's Translator as the source of phrase meanings.

import type { PhraseItem } from './items';
import { median } from './median';
import type { LocalRunFile } from './local-run';
import { checkExpected } from './phrase-report';
import type { TranslationRun } from './translation';

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderTranslationReport(file: LocalRunFile, translation: TranslationRun, items: PhraseItem[]): string {
  const lines = [`# Chrome Translator for phrase meanings · ${translation.language ?? 'nl'} → ${file.helpLanguage}`, ''];
  lines.push('| | |', '| --- | --- |');
  lines.push(`| Browser | ${/Chrome\/\d+/.exec(file.userAgent)?.[0] ?? file.userAgent} |`);
  lines.push(`| Opening the translator | ${translation.createMs === undefined ? '–' : `${(translation.createMs / 1000).toFixed(1)} s`} |`);
  const ms = median(translation.ms);
  lines.push(`| One translation (median of ${translation.ms.length}) | ${ms === undefined ? '–' : `${Math.round(ms)} ms`} |`, '');
  if (translation.error) {
    lines.push(`**No translations:** ${translation.error}`, '');
    return `${lines.join('\n')}\n`;
  }

  lines.push('Scores as for phrase help: 2 = right for this sentence, 1 = roughly right or too vague, 0 = wrong or missing.', '');
  lines.push('## Best case: the expected phrase, translated', '');
  lines.push('| ID | Expected | Chrome | Meaning (0/1/2) | Comment |', '| --- | --- | --- | --- | --- |');
  for (const item of items) {
    const found = translation.expected.find((entry) => entry.id === item.id);
    item.expected.forEach((expected, index) => {
      lines.push(`| ${item.id} | ${cell(`${expected.lemma}: ${expected.meaning_tr}`)} | ${cell(found?.lemmas[index] ?? '–')} | | |`);
    });
  }

  for (const run of file.runs) {
    lines.push('', `## Real case: the phrase ${run.label} found, translated`, '');
    lines.push('| ID | Expected | Model: dictionary form | Model: meaning | Chrome | Meaning (0/1/2) | Comment |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const item of items) {
      const phrases = run.phrases.find((answer) => answer.id === item.id)?.phrases ?? [];
      const lemmas = translation.found.find((entry) => entry.model === run.model && entry.id === item.id)?.lemmas ?? [];
      for (const { lemma, meaning_tr, match } of checkExpected(item, phrases)) {
        const start = `| ${item.id} | ${cell(`${lemma}: ${meaning_tr}`)}`;
        if (!match) lines.push(`${start} | **not marked** | – | – | 0 | |`);
        else lines.push(`${start} | ${cell(match.lemma)} | ${cell(match.meaning)} | ${cell(lemmas[phrases.indexOf(match)] ?? '–')} | | |`);
      }
    }
  }

  lines.push('', '## Whole sentences', '');
  for (const item of items) {
    const found = translation.expected.find((entry) => entry.id === item.id);
    lines.push(`- **${item.id}** ${item.text}  `, `  ${found?.sentence ?? '–'}`);
  }
  return `${lines.join('\n')}\n`;
}
