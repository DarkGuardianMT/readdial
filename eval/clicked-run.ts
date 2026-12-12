// Compares the four ways to explain a clicked word (src/lib/phrases/clicked.ts)
// on the phrase sentences: for every expected phrase the eval page "clicks" its
// first word and asks each way once. Answers are saved as JSON and scored by
// hand in the report (clicked-report.ts).
// Pure module: the provider and the translator are passed in.

import { describeProviderError } from '../src/lib/providers/errors';
import { ProviderError, type ChatProvider } from '../src/lib/providers/types';
import { CLICKED_WAYS, explainClicked, type ClickedResult, type ClickedWay, type TranslateText } from '../src/lib/phrases/clicked';
import { findParts, tokenize } from '../src/lib/phrases/locate';
import type { HelpLanguage, Level } from '../src/lib/settings/schema';
import type { PhraseItem } from './items';

export const CLICKED_RUN_FORMAT = 'readdial-clicked-eval-1';

export interface ClickedAnswer {
  id: string;
  /** The sentence that was sent: shows later that the data has not changed. */
  input: string;
  /** Which expected phrase was clicked, by its place in `expected`. */
  expected: number;
  /** The clicked word. */
  word: string;
  way: ClickedWay;
  /** The whole click: model requests and translations. */
  ms: number;
  error?: string;
  result?: ClickedResult;
}

export interface ClickedModelRun {
  model: string;
  label: string;
  startedAt: string;
  answers: ClickedAnswer[];
}

export interface ClickedRunFile {
  format: typeof CLICKED_RUN_FORMAT;
  gpu: string;
  userAgent: string;
  level: Level;
  helpLanguage: HelpLanguage;
  runs: ClickedModelRun[];
}

/** One click per expected phrase: its first word. */
export function clicksFor(item: PhraseItem): { expected: number; offset: number; word: string }[] {
  const tokens = tokenize(item.text);
  return item.expected.map((expected, index) => {
    const first = findParts(tokens, expected.parts)?.[0]?.[0];
    const token = first === undefined ? undefined : tokens[first];
    if (!token) throw new Error(`${item.id}: expected parts ${JSON.stringify(expected.parts)} are not in the sentence.`);
    return { expected: index, offset: token.start, word: token.word };
  });
}

export async function runClickedEval(
  provider: ChatProvider,
  translate: TranslateText,
  sentences: PhraseItem[],
  options: { level: Level; helpLanguage: HelpLanguage; signal?: AbortSignal; onProgress?: (done: number, total: number) => void },
): Promise<ClickedAnswer[]> {
  const { level, helpLanguage, signal, onProgress } = options;
  const clicks = sentences.flatMap((item) => clicksFor(item).map((click) => ({ item, ...click })));
  const total = clicks.length * CLICKED_WAYS.length;
  const answers: ClickedAnswer[] = [];
  for (const { item, expected, offset, word } of clicks) {
    for (const way of CLICKED_WAYS) {
      signal?.throwIfAborted();
      const start = performance.now();
      const answer: ClickedAnswer = { id: item.id, input: item.text, expected, word, way, ms: 0 };
      try {
        answer.result = await explainClicked(provider, translate, item.text, offset, way, {
          level,
          language: 'nl',
          helpLanguage,
          signal,
        });
      } catch (error) {
        signal?.throwIfAborted();
        answer.error = error instanceof ProviderError ? describeProviderError(error) : String(error);
      }
      answer.ms = Math.round(performance.now() - start);
      answers.push(answer);
      onProgress?.(answers.length, total);
    }
  }
  return answers;
}

export function isClickedRunFile(json: unknown): json is ClickedRunFile {
  const file = json as Partial<ClickedRunFile> | null;
  return file?.format === CLICKED_RUN_FORMAT && Array.isArray(file.runs);
}
