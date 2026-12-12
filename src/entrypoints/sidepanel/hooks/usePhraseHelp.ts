import { useEffect, useRef, useState } from 'react';
import type { Article } from '@/lib/extract/types';
import { analyzePhrases, type LocatedPhrase } from '@/lib/phrases/analyze';
import { mergePhrases } from '@/lib/phrases/locate';
import { LATEST_PHRASE_PROMPT_VERSION } from '@/lib/phrases/prompts';
import type { ChatProvider } from '@/lib/providers/types';
import { activeModelKey, type Settings } from '@/lib/settings/schema';
import { describeSimplifyError } from '@/lib/simplify/queue';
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
   * of other work) and looks up the rest of the paragraph afterwards.
   */
  analyze: (text: string, focus?: number) => void;
  /** Whole sentences in the help language, where that is used. */
  sentences: SentenceHelp | null;
}

/**
 * Phrase help for any paragraph on the panel (simplified or original). Results
 * are kept per text, model, help language and level, so a paragraph is
 * analysed once and every phrase in it then opens without a new request.
 * Requests still on their way are cancelled when the article, the model or
 * the permission to use it changes.
 */
export function usePhraseHelp(provider: ChatProvider | null, settings: Settings, article: Article | null): PhraseHelp {
  const cacheRef = useRef(new Map<string, PhraseState>());
  /** Paragraphs whose whole lookup is done or on its way. */
  const wholeRef = useRef(new Set<string>());
  const [, setVersion] = useState(0);
  const providerRef = useRef(provider);
  providerRef.current = provider;
  const controllerRef = useRef(new AbortController());

  const sentences = useSentenceHelp(settings);

  const { level, targetLanguage, helpLanguage } = settings;
  // A local model writes a few words a second, so a whole list takes long.
  const wordFirst = settings.provider === 'webllm';
  const model = activeModelKey(settings);
  const keyFor = (text: string) => `${model}|${helpLanguage}|${level}|${LATEST_PHRASE_PROMPT_VERSION}|${text}`;

  const set = (key: string, state: PhraseState) => {
    cacheRef.current.set(key, state);
    setVersion((version) => version + 1);
  };

  /** Looks up the rest of a paragraph after a clicked word, once the model has nothing else to do. */
  const lookUpRest = (current: ChatProvider, text: string, key: string, signal: AbortSignal) => {
    if (wholeRef.current.has(key)) return;
    wholeRef.current.add(key);
    const known = cacheRef.current.get(key)?.phrases ?? [];
    analyzePhrases(current, text, { level, language: targetLanguage, helpLanguage, signal, priority: 'background' }, known)
      .then((result) => {
        const now = cacheRef.current.get(key);
        if (now) set(key, { ...now, phrases: mergePhrases(now.phrases, result.phrases) });
      })
      // Not shown: the clicked word is explained already. A later click tries again.
      .catch(() => wholeRef.current.delete(key));
  };

  const available = provider !== null;
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    return () => controller.abort();
  }, [article, model, available]);

  return {
    available,
    sentences,
    get: (text) => cacheRef.current.get(keyFor(text)),
    analyze: (text, focus) => {
      const current = providerRef.current;
      const key = keyFor(text);
      const before = cacheRef.current.get(key);
      if (!current || before?.status === 'loading') return;
      const already = before?.phrases ?? [];
      const { signal } = controllerRef.current;
      const clickedOnly = wordFirst && focus !== undefined;
      set(key, { status: 'loading', phrases: already });
      analyzePhrases(
        current,
        text,
        { level, language: targetLanguage, helpLanguage, focus, signal, scope: clickedOnly ? 'clicked' : 'paragraph', priority: 'user' },
        already,
      )
        .then((result) => {
          // The rest of the paragraph may have arrived meanwhile.
          const now = cacheRef.current.get(key)?.phrases ?? already;
          set(key, { status: 'done', phrases: mergePhrases(now, result.phrases) });
          if (clickedOnly) lookUpRest(current, text, key, signal);
          else wholeRef.current.add(key);
        })
        .catch((error: unknown) => {
          // Cancelled because the article, model or permission changed: forget
          // the attempt, so a later click asks again.
          if (signal.aborted) {
            if (before) set(key, before);
            else {
              cacheRef.current.delete(key);
              setVersion((version) => version + 1);
            }
            return;
          }
          const described = describeSimplifyError(error);
          set(key, { status: 'error', phrases: already, message: described?.message ?? 'The request was cancelled.' });
        });
    },
  };
}
