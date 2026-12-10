// Reads the evaluation data from eval/data/*.jsonl (Node only).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseJsonl, type EvalItem, type PhraseItem, type Split } from './items';

export * from './items';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'data');

function load<T>(file: string): T[] {
  return parseJsonl<T>(readFileSync(join(DATA_DIR, file), 'utf8'), file);
}

export function loadSplit(split: Split): EvalItem[] {
  return load<EvalItem>(`${split}.jsonl`);
}

export function loadPhraseItems(): PhraseItem[] {
  return load<PhraseItem>('phrases-dev.jsonl');
}
