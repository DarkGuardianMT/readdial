// Tries Chrome's built-in Translator as the source of the meanings in phrase
// help: the model finds the phrase, Chrome translates its dictionary form.
// Pure module: the translate function is passed in.

import type { EvalLanguage, PhraseItem } from './items';
import type { LocalModelRun } from './local-run';

export type Translate = (text: string) => Promise<string>;

export interface TranslationRun {
  /** The language translated from (default: nl). */
  language?: EvalLanguage;
  /** Why there are no translations, e.g. the browser does not have them. */
  error?: string;
  /** Opening the translator, with the download of the language pack if needed. */
  createMs?: number;
  /** How long each translation took. */
  ms: number[];
  /** The best case: the expected phrases, translated in their dictionary form. */
  expected: { id: string; sentence: string; lemmas: string[] }[];
  /** The real case: the phrases each model found, in the order of its answer. */
  found: { model: string; id: string; lemmas: string[] }[];
}

export async function translatePhrases(
  translate: Translate,
  sentences: PhraseItem[],
  runs: LocalModelRun[],
  signal?: AbortSignal,
): Promise<TranslationRun> {
  const result: TranslationRun = { ms: [], expected: [], found: [] };
  const timed = async (text: string): Promise<string> => {
    signal?.throwIfAborted();
    const start = performance.now();
    const translation = await translate(text);
    result.ms.push(Math.round(performance.now() - start));
    return translation;
  };
  const all = async (texts: string[]): Promise<string[]> => {
    const translations: string[] = [];
    for (const text of texts) translations.push(await timed(text));
    return translations;
  };
  for (const item of sentences) {
    const lemmas = await all(item.expected.map((expected) => expected.lemma));
    result.expected.push({ id: item.id, sentence: await timed(item.text), lemmas });
  }
  for (const run of runs) {
    for (const { id, phrases } of run.phrases) {
      if (phrases) result.found.push({ model: run.model, id, lemmas: await all(phrases.map((phrase) => phrase.lemma)) });
    }
  }
  return result;
}
