// The shape of the evaluation data. Pure module: read by the Node scripts
// (through data.ts) and by the eval page in the browser.

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

/** Languages with a set of their own. Dutch keeps the original file names. */
export const EVAL_LANGUAGES = ['nl', 'en'] as const;
export type EvalLanguage = (typeof EVAL_LANGUAGES)[number];

// 'phrasal-verb' and 'uncertainty' came with the English set (2026-12-18);
// the Dutch paragraphs were not tagged for uncertainty.
export const TAGS = ['number', 'date', 'negation', 'condition', 'separable-verb', 'phrasal-verb', 'uncertainty', 'quote'] as const;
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

/** One JSON object per line; `name` is for the error message. */
export function parseJsonl<T>(raw: string, name: string): T[] {
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      try {
        return JSON.parse(line) as T;
      } catch {
        throw new Error(`${name} line ${index + 1} is not valid JSON.`);
      }
    });
}
