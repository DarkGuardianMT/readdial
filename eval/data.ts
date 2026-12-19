// Reads the evaluation data from eval/data/*.jsonl (Node only).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseJsonl, type EvalItem, type EvalLanguage, type PhraseItem, type Split } from './items';

export * from './items';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'data');

function load<T>(file: string): T[] {
  return parseJsonl<T>(readFileSync(join(DATA_DIR, file), 'utf8'), file);
}

/** Dutch files have no prefix (dev.jsonl); other languages do (en-dev.jsonl). */
function fileName(name: string, language: EvalLanguage): string {
  return language === 'nl' ? `${name}.jsonl` : `${language}-${name}.jsonl`;
}

export function loadSplit(split: Split, language: EvalLanguage = 'nl'): EvalItem[] {
  return load<EvalItem>(fileName(split, language));
}

/** "names": sentences with names, to click (phrases-names-dev.jsonl). */
export function loadPhraseItems(language: EvalLanguage = 'nl', set: 'phrases' | 'names' = 'phrases'): PhraseItem[] {
  return load<PhraseItem>(fileName(set === 'names' ? 'phrases-names-dev' : 'phrases-dev', language));
}
