import { useState } from 'react';
import { runsOnDevice, type ReadingSettings } from '@/lib/settings/schema';
import {
  SentenceTranslations,
  chromeTranslatorApi,
  type AnyLanguagePair,
  type TranslationState,
} from '@/lib/translate/chrome-translator';

export interface SentenceHelp {
  get: (sentence: string) => TranslationState | undefined;
  translate: (sentence: string) => void;
  /** Any short text between two languages, with the same translators (phrase help). */
  text: (text: string, from: string, to: string) => Promise<string>;
  /** Opens the translators for these pairs while the reader's click is recent. */
  prepare: (pairs: AnyLanguagePair[]) => void;
}

/**
 * The whole sentence in the reader's own language, by Chrome's Translator.
 * Only next to a local model: on the dev data Chrome got far more meanings
 * right than those models, while cloud models explain phrases well themselves.
 * Null when it is not used or this browser does not have it.
 */
export function useSentenceHelp(settings: ReadingSettings): SentenceHelp | null {
  const [, setVersion] = useState(0);
  const [translations] = useState(() => {
    const api = chromeTranslatorApi();
    return api && new SentenceTranslations(api, () => setVersion((version) => version + 1));
  });
  // An English page with help in English has nothing to translate.
  if (!translations || !runsOnDevice(settings) || settings.language === settings.helpLanguage) return null;

  const pair = { from: settings.language, to: settings.helpLanguage };
  return {
    get: (sentence) => translations.get(sentence, pair),
    translate: (sentence) => void translations.translate(sentence, pair),
    text: (text, from, to) => translations.text(text, { from, to }),
    prepare: (pairs) => translations.prepare(pairs),
  };
}
