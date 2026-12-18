// Runs the dev data on a local model and describes the file the eval page
// saves. The page only records answers; checks and reports are made in Node
// (see local-report.ts), by the same code as for cloud models.
// Pure module: the provider is passed in.

import { describeProviderError } from '../src/lib/providers/errors';
import { ProviderError, type ChatProvider, type Speed, type Usage } from '../src/lib/providers/types';
import { analyzePhrases, type LocatedPhrase } from '../src/lib/phrases/analyze';
import { LATEST_PHRASE_PROMPT_VERSION, type PhrasePromptVersion } from '../src/lib/phrases/prompts';
import type { HelpLanguage, Level } from '../src/lib/settings/schema';
import { LOCAL_PROMPT_VERSION, type PromptVersion } from '../src/lib/simplify/prompts';
import { simplifyParagraph } from '../src/lib/simplify/simplify';
import type { EvalItem, EvalLanguage, PhraseItem } from './items';
import type { TranslationRun } from './translation';

export const LOCAL_RUN_FORMAT = 'readdial-local-eval-1';

interface Answer {
  id: string;
  /** The text that was sent: shows later that the data has not changed. */
  input: string;
  ms: number;
  error?: string;
  usage?: Usage;
  speed?: Speed;
}

export interface SimplifyAnswer extends Answer {
  output?: string;
  /** The first answer left out most of the paragraph or got a number wrong; `output` is the second one. */
  askedAgain?: true;
}

export interface PhraseAnswer extends Answer {
  phrases?: LocatedPhrase[];
  dropped?: number;
}

export interface LoadTimes {
  /** Only when (part of) the model still had to be downloaded. */
  downloadMs?: number;
  /** From disk into graphics memory. */
  loadMs: number;
  /** Compiling the GPU programs and a first tiny request. */
  prepareMs: number;
}

export interface LocalModelRun {
  model: string;
  label: string;
  /** What this run used; older files have it only once, for the whole file. */
  language?: EvalLanguage;
  level?: Level;
  promptVersion?: PromptVersion;
  startedAt: string;
  load: LoadTimes;
  simplify: SimplifyAnswer[];
  phrases: PhraseAnswer[];
}

export interface LocalRunFile {
  format: typeof LOCAL_RUN_FORMAT;
  /** The graphics card the browser picked, e.g. "nvidia lovelace". */
  gpu: string;
  userAgent: string;
  level: Level;
  helpLanguage: HelpLanguage;
  promptVersion: PromptVersion;
  phrasePromptVersion: PhrasePromptVersion;
  runs: LocalModelRun[];
  /** Only when Chrome's Translator was tried too. */
  translation?: TranslationRun;
}

export interface LocalEvalOptions {
  level: Level;
  helpLanguage: HelpLanguage;
  /** The language of the data (default: nl). */
  language?: EvalLanguage;
  /** Default: the version local models use in the extension. */
  promptVersion?: PromptVersion;
  /** Also ask for phrase help (default: true). */
  phrases?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Asks for every paragraph and sentence once, one after the other. */
export async function runLocalEval(
  provider: ChatProvider,
  data: { paragraphs: EvalItem[]; sentences: PhraseItem[] },
  { level, helpLanguage, language = 'nl', promptVersion = LOCAL_PROMPT_VERSION, phrases: withPhrases = true, signal, onProgress }: LocalEvalOptions,
): Promise<Pick<LocalModelRun, 'simplify' | 'phrases'>> {
  const sentences = withPhrases ? data.sentences : [];
  const total = data.paragraphs.length + sentences.length;
  let done = 0;
  let last: { usage?: Usage; speed?: Speed } = {};
  // Also keeps the numbers of answers that turn out to be unusable.
  const recording: ChatProvider = {
    ...provider,
    chat: async (messages, options) => {
      const result = await provider.chat(messages, options);
      last = { usage: result.usage, speed: result.speed };
      return result;
    },
  };

  async function ask<T extends object>(item: { id: string; text: string }, run: () => Promise<T>): Promise<Answer & Partial<T>> {
    signal?.throwIfAborted();
    last = {};
    const start = performance.now();
    let value: Partial<T> = {};
    let failure: { error?: string } = {};
    try {
      value = await run();
    } catch (error) {
      signal?.throwIfAborted();
      failure = { error: error instanceof ProviderError ? describeProviderError(error) : String(error) };
    }
    const ms = Math.round(performance.now() - start);
    onProgress?.(++done, total);
    return { id: item.id, input: item.text, ms, ...last, ...failure, ...value };
  }

  const simplify: SimplifyAnswer[] = [];
  for (const item of data.paragraphs) {
    simplify.push(
      await ask(item, async () => {
        const result = await simplifyParagraph(recording, item.text, {
          level,
          language,
          promptVersion,
          signal,
        });
        return { output: result.text, ...(result.askedAgain ? { askedAgain: true as const } : {}) };
      }),
    );
  }
  const phrases: PhraseAnswer[] = [];
  for (const item of sentences) {
    phrases.push(
      await ask(item, async () => {
        const result = await analyzePhrases(recording, item.text, {
          level,
          language,
          helpLanguage,
          promptVersion: LATEST_PHRASE_PROMPT_VERSION,
          signal,
        });
        return { phrases: result.phrases, dropped: result.dropped };
      }),
    );
  }
  return { simplify, phrases };
}

export function parseLocalRunFile(raw: string): LocalRunFile {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('This file is not JSON.');
  }
  const file = json as Partial<LocalRunFile> | null;
  if (file?.format !== LOCAL_RUN_FORMAT || !Array.isArray(file.runs)) {
    throw new Error('This file was not saved by the ReadDial eval page (or by another version of it).');
  }
  return file as LocalRunFile;
}

/** Pairs each data item with its answer; refuses answers to another text. */
export function matchAnswers<I extends { id: string; text: string }, A extends Answer>(items: I[], answers: A[]): [I, A][] {
  return answers.map((answer) => {
    const item = items.find((candidate) => candidate.id === answer.id);
    if (!item || item.text !== answer.input) {
      throw new Error(`${answer.id}: the evaluation data has changed since this run. Run the eval page again.`);
    }
    return [item, answer];
  });
}
