// Compares plain simplification with keeping the rule sentences
// (keep-rules.ts) on a local model, side by side in one run of the eval page.
// Answers are saved as JSON and read by hand in the report (keep-report.ts).
// Pure module: the provider is passed in.

import { describeProviderError } from '../src/lib/providers/errors';
import { ProviderError, type ChatProvider } from '../src/lib/providers/types';
import type { Level } from '../src/lib/settings/schema';
import type { PromptVersion } from '../src/lib/simplify/prompts';
import { simplifyParagraph } from '../src/lib/simplify/simplify';
import type { EvalItem } from './items';
import { simplifyAroundRules, splitParts, type KeptPart } from './keep-rules';

export const KEEP_RUN_FORMAT = 'readdial-keep-eval-1';
/** The experiment was measured on v2 (2026-12-16); it stays on it. */
export const KEEP_PROMPT_VERSION: PromptVersion = 'v2';

/**
 * The first B1 round is the result that counts; the other two show how much
 * the answers vary by chance. A2 was never measured on a local model.
 */
export const KEEP_ROUNDS: { level: Level; round: number }[] = [
  { level: 'B1', round: 1 },
  { level: 'B1', round: 2 },
  { level: 'B1', round: 3 },
  { level: 'A2', round: 1 },
];

export interface KeepAnswer {
  output?: string;
  error?: string;
  /** All requests for the paragraph together. */
  ms: number;
  askedAgain?: true;
  /** Only when rule sentences were kept: which ones. */
  parts?: KeptPart[];
}

export interface KeepPair {
  id: string;
  /** The text that was sent: shows later that the data has not changed. */
  input: string;
  level: Level;
  round: number;
  plain: KeepAnswer;
  /**
   * Missing when the paragraph has no rule sentence: both ways would then send
   * the same request, and a second answer would only add chance differences.
   */
  keep?: KeepAnswer;
}

export interface KeepModelRun {
  model: string;
  label: string;
  startedAt: string;
  pairs: KeepPair[];
}

export interface KeepRunFile {
  format: typeof KEEP_RUN_FORMAT;
  gpu: string;
  userAgent: string;
  promptVersion: PromptVersion;
  runs: KeepModelRun[];
}

export interface KeepEvalOptions {
  rounds?: typeof KEEP_ROUNDS;
  signal?: AbortSignal;
  /** After every paragraph, so that a stopped run can still be saved. */
  onPair?: (pair: KeepPair, done: number, total: number) => void;
}

async function timed(signal: AbortSignal | undefined, run: () => Promise<Omit<KeepAnswer, 'ms' | 'error'>>): Promise<KeepAnswer> {
  signal?.throwIfAborted();
  const start = performance.now();
  let answer: Omit<KeepAnswer, 'ms'>;
  try {
    answer = await run();
  } catch (error) {
    signal?.throwIfAborted();
    answer = { error: error instanceof ProviderError ? describeProviderError(error) : String(error) };
  }
  return { ...answer, ms: Math.round(performance.now() - start) };
}

export async function runKeepEval(
  provider: ChatProvider,
  paragraphs: EvalItem[],
  { rounds = KEEP_ROUNDS, signal, onPair }: KeepEvalOptions,
): Promise<KeepPair[]> {
  const total = paragraphs.length * rounds.length;
  const pairs: KeepPair[] = [];
  for (const [roundIndex, { level, round }] of rounds.entries()) {
    const options = { level, language: 'nl', promptVersion: KEEP_PROMPT_VERSION, signal } as const;
    for (const { id, text } of paragraphs) {
      const plain = () =>
        timed(signal, async () => {
          const result = await simplifyParagraph(provider, text, options);
          return { output: result.text, ...(result.askedAgain ? { askedAgain: true as const } : {}) };
        });
      const keep = () =>
        timed(signal, async () => {
          const { text: output, ...rest } = await simplifyAroundRules(provider, text, options);
          return { output, ...rest };
        });
      const pair = { id, input: text, level, round };
      let done: KeepPair;
      if (!splitParts(text).some((part) => part.kept)) {
        done = { ...pair, plain: await plain() };
      } else if (roundIndex % 2 === 0) {
        done = { ...pair, plain: await plain(), keep: await keep() };
      } else {
        // The other way round, so that neither way always runs second.
        const kept = await keep();
        done = { ...pair, plain: await plain(), keep: kept };
      }
      pairs.push(done);
      onPair?.(done, pairs.length, total);
    }
  }
  return pairs;
}

export function isKeepRunFile(json: unknown): json is KeepRunFile {
  const file = json as Partial<KeepRunFile> | null;
  return file?.format === KEEP_RUN_FORMAT && Array.isArray(file.runs);
}
