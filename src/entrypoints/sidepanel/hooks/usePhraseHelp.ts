import { useEffect, useRef, useState } from 'react';
import type { Article } from '@/lib/extract/types';
import { analyzePhrases, type LocatedPhrase } from '@/lib/phrases/analyze';
import { analyzeViaEnglish, explainClicked, type TranslateText } from '@/lib/phrases/clicked';
import { mergePhrases } from '@/lib/phrases/locate';
import { clickedRequestFor, phrasePromptVersionFor } from '@/lib/phrases/prompts';
import type { ChatProvider } from '@/lib/providers/types';
import { activeModelKey, runsOnDevice, type ReadingSettings } from '@/lib/settings/schema';
import { describeSimplifyError } from '@/lib/simplify/queue';
import { uiText } from '@/lib/i18n';
import { saveLookup } from '@/lib/notebook/store';
import { useSentenceHelp, type SentenceHelp } from './useSentenceHelp';

export type PhraseState =
  /** Phrases found so far stay visible while more are looked up. */
  | { status: 'loading'; phrases: LocatedPhrase[] }
  | { status: 'done'; phrases: LocatedPhrase[] }
  | { status: 'error'; phrases: LocatedPhrase[]; message: string };

export interface PhraseHelp {
  /** False when no model is set up: the text is shown without phrase help. */
  available: boolean;
  get: (text: string) => PhraseState | undefined;
  /**
   * Looks up the phrases of one paragraph. With a click position, the model is
   * also told which word the reader clicked, so that word gets an explanation.
   * A local model first explains only the clicked word (a short answer, ahead
   * of other work) and looks up the rest of the paragraph afterwards. It
   * writes English, and Chrome's Translator turns that into the help language
   * (see src/lib/phrases/clicked.ts); without the Translator it writes the
   * help language itself. ChatGPT is asked only about the clicked word too,
   * and nothing more: that spares the reader's plan.
   */
  analyze: (text: string, focus?: number) => void;
  /** Whole sentences in the help language, where that is used. */
  sentences: SentenceHelp | null;
  /** The reader opened this phrase's meaning: it goes in the word notebook. */
  opened: (text: string, phrase: LocatedPhrase) => void;
}

/**
 * Phrase help for any paragraph on the panel (simplified or original). Results
 * are kept per text, model, help language and level, so a paragraph is
 * analysed once and every phrase in it then opens without a new request.
 * Requests still on their way are cancelled when the article, the model, its
 * key, the permission to use it, the level or the help language changes.
 */
export function usePhraseHelp(
  provider: ChatProvider | null,
  settings: ReadingSettings,
  article: Article | null,
  credential: string,
): PhraseHelp {
  const cacheRef = useRef(new Map<string, PhraseState>());
  /** Paragraphs whose whole lookup is done or on its way. */
  const wholeRef = useRef(new Set<string>());
  const [, setVersion] = useState(0);
  const providerRef = useRef(provider);
  providerRef.current = provider;
  const controllerRef = useRef(new AbortController());

  const sentences = useSentenceHelp(settings);

  const { level, language, helpLanguage } = settings;
  // A local model writes a few words a second, so a whole list takes long.
  const wordFirst = runsOnDevice(settings);
  const clickedRequest = clickedRequestFor(settings.provider);
  // Chrome translates what a local model writes in English: far better than its own Turkish.
  const viaChrome = wordFirst && helpLanguage !== 'en' && sentences !== null;
  const model = activeModelKey(settings);
  const way = viaChrome ? 'chrome' : 'model';
  const promptVersion = phrasePromptVersionFor(settings.provider);
  const keyFor = (text: string) => `${model}|${helpLanguage}|${language}|${level}|${promptVersion}|${way}|${text}`;

  /**
   * Phrases of a whole paragraph, new ones only. Through Chrome when it is
   * used; when the Translator fails, the model writes the help language itself.
   */
  const paragraphPhrases = async (
    current: ChatProvider,
    text: string,
    known: LocatedPhrase[],
    signal: AbortSignal,
    priority: 'user' | 'background',
    focus?: number,
  ): Promise<LocatedPhrase[]> => {
    const options = { level, language, helpLanguage, focus, signal, priority, promptVersion, showPlace: clickedRequest.showPlace };
    if (sentences && viaChrome) {
      let translatorFailed = false;
      const translate: TranslateText = (input, from, to) =>
        sentences.text(input, from, to).catch((error: unknown) => {
          translatorFailed = true;
          throw error;
        });
      try {
        return await analyzeViaEnglish(current, translate, text, options, known);
      } catch (error) {
        if (!translatorFailed || signal.aborted) throw error;
      }
    }
    return (await analyzePhrases(current, text, options, known)).phrases;
  };

  const set = (key: string, state: PhraseState) => {
    cacheRef.current.set(key, state);
    setVersion((version) => version + 1);
  };

  /** Looks up the rest of a paragraph after a clicked word, once the model has nothing else to do. */
  const lookUpRest = (current: ChatProvider, text: string, key: string, signal: AbortSignal) => {
    if (wholeRef.current.has(key)) return;
    wholeRef.current.add(key);
    const known = cacheRef.current.get(key)?.phrases ?? [];
    paragraphPhrases(current, text, known, signal, 'background')
      .then((phrases) => {
        const now = cacheRef.current.get(key);
        if (now) set(key, { ...now, phrases: mergePhrases(now.phrases, phrases) });
      })
      // Not shown: the clicked word is explained already. A later click tries again.
      .catch(() => wholeRef.current.delete(key));
  };

  const available = provider !== null;
  // A local model has none.
  const usedCredential = runsOnDevice(settings) ? '' : credential;
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    return () => controller.abort();
  }, [article, model, usedCredential, available, level, helpLanguage]);

  const articleRef = useRef(article);
  articleRef.current = article;

  return {
    available,
    sentences,
    opened: (text, phrase) => {
      const current = articleRef.current;
      void saveLookup({
        text,
        spans: phrase.spans,
        lemma: phrase.lemma,
        meaning: phrase.meaning,
        explanation: phrase.explanation,
        pageLanguage: language,
        helpLanguage,
        // Pasted text has no page to go back to.
        url: current?.source === 'page' ? current.url : null,
      });
    },
    get: (text) => cacheRef.current.get(keyFor(text)),
    analyze: (text, focus) => {
      const current = providerRef.current;
      const key = keyFor(text);
      const before = cacheRef.current.get(key);
      if (!current || before?.status === 'loading') return;
      const already = before?.phrases ?? [];
      const { signal } = controllerRef.current;
      const clickedOnly = (wordFirst || clickedRequest.scope === 'clicked') && focus !== undefined;
      // Before any await: Chrome opens a translator only right after a click.
      if (viaChrome) sentences?.prepare([{ from: language, to: helpLanguage }, { from: 'en', to: helpLanguage }]);
      set(key, { status: 'loading', phrases: already });
      const options = { level, language, helpLanguage, signal, priority: 'user' as const, showPlace: clickedRequest.showPlace };
      let lookup: Promise<LocatedPhrase[]>;
      if (clickedOnly && viaChrome && sentences) {
        // Measured best: English meaning through Chrome, checked against the
        // translated sentence; the model picks when the two disagree.
        lookup = explainClicked(current, sentences.text, text, focus, 'combined', options).then((result) =>
          result.phrase ? [result.phrase] : [],
        );
      } else if (clickedOnly) {
        const request = wordFirst ? { scope: 'clicked' as const } : clickedRequest;
        lookup = analyzePhrases(current, text, { ...options, focus, ...request }, already).then((result) => result.phrases);
      } else {
        lookup = paragraphPhrases(current, text, already, signal, 'user', focus);
      }
      lookup
        .then((phrases) => {
          // The rest of the paragraph may have arrived meanwhile.
          const now = cacheRef.current.get(key)?.phrases ?? already;
          set(key, { status: 'done', phrases: mergePhrases(now, phrases) });
          if (clickedOnly) {
            if (wordFirst) lookUpRest(current, text, key, signal);
          } else wholeRef.current.add(key);
        })
        .catch((error: unknown) => {
          // Cancelled because the article or a setting changed (see above):
          // forget the attempt, so a later click asks again.
          if (signal.aborted) {
            if (before) set(key, before);
            else {
              cacheRef.current.delete(key);
              setVersion((version) => version + 1);
            }
            return;
          }
          const described = describeSimplifyError(error);
          set(key, { status: 'error', phrases: already, message: described?.message ?? uiText().phrase.cancelled });
        });
    },
  };
}
