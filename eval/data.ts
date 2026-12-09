// Reads the evaluation paragraphs from eval/data/*.jsonl (Node only).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

export const TAGS = ['number', 'date', 'negation', 'condition', 'separable-verb', 'quote'] as const;
export type Tag = (typeof TAGS)[number];

export interface EvalItem {
  id: string;
  text: string;
  source_url: string;
  source: string;
  license: string;
  retrieved: string;
  tags: Tag[];
}

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'data');

export function loadSplit(split: Split): EvalItem[] {
  const raw = readFileSync(join(DATA_DIR, `${split}.jsonl`), 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      try {
        return JSON.parse(line) as EvalItem;
      } catch {
        throw new Error(`${split}.jsonl line ${index + 1} is not valid JSON.`);
      }
    });
}

/** One sentence for the phrase help eval, with the phrases a reader needs explained. */
export interface PhraseItem {
  id: string;
  /** The dev paragraph the sentence is quoted from. */
  source_id: string;
  text: string;
  expected: { parts: string[]; lemma: string; meaning_tr: string }[];
  source_url: string;
  source: string;
  license: string;
  retrieved: string;
}

export function loadPhraseItems(): PhraseItem[] {
  const raw = readFileSync(join(DATA_DIR, 'phrases-dev.jsonl'), 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      try {
        return JSON.parse(line) as PhraseItem;
      } catch {
        throw new Error(`phrases-dev.jsonl line ${index + 1} is not valid JSON.`);
      }
    });
}
