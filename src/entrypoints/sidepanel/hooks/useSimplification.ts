import { useEffect, useMemo, useRef, useState } from 'react';
import type { Article } from '@/lib/extract/types';
import { createGuardedProvider } from '@/lib/providers/guarded-provider';
import type { ChatProvider } from '@/lib/providers/types';
import { activeModelKey, type Settings } from '@/lib/settings/schema';
import { LATEST_PROMPT_VERSION } from '@/lib/simplify/prompts';
import {
  SIMPLIFY_CONCURRENCY,
  simplifiableIndices,
  startSimplifyQueue,
  type ParagraphState,
  type SimplifyQueue,
} from '@/lib/simplify/queue';
import { simplifyParagraph } from '@/lib/simplify/simplify';

type States = Record<number, ParagraphState>;

export interface Simplification {
  /** State of each simplified block, by block index; missing means "show the original". */
  states: States;
  /** Block indices being simplified, in reading order. */
  indices: number[];
  /** The provider in use, or null when nothing is simplified (setup not complete). */
  provider: ChatProvider | null;
  retry: (index: number) => void;
  retryFailed: () => void;
}

/**
 * Simplifies the article's paragraphs at the chosen level as soon as it is
 * shown. Results are kept per level and model, so switching back to a level
 * shows them again without new requests.
 */
export function useSimplification(article: Article | null, settings: Settings, apiKey: string, enabled: boolean): Simplification {
  const [states, setStates] = useState<States>({});
  const queueRef = useRef<SimplifyQueue | null>(null);
  const cacheRef = useRef(new WeakMap<Article, Map<string, States>>());

  // Rebuilt on every render, so a new key or new limits apply at once,
  // also to retries of a queue that is already running.
  const provider = enabled ? createGuardedProvider(settings, apiKey) : null;
  const providerRef = useRef(provider);
  providerRef.current = provider;

  const maxParagraphs = settings.limits.maxParagraphsPerPage;
  const indices = useMemo(
    () => (article ? simplifiableIndices(article.blocks, maxParagraphs) : []),
    [article, maxParagraphs],
  );
  const { level, targetLanguage } = settings;
  const runKey = enabled ? `${level}|${activeModelKey(settings)}|${LATEST_PROMPT_VERSION}` : null;
  // A local model writes one answer at a time, so a second request would only wait.
  const concurrency = settings.provider === 'webllm' ? 1 : SIMPLIFY_CONCURRENCY;

  useEffect(() => {
    queueRef.current = null;
    if (!article || runKey === null) {
      setStates({});
      return;
    }

    let perArticle = cacheRef.current.get(article);
    if (!perArticle) {
      perArticle = new Map();
      cacheRef.current.set(article, perArticle);
    }
    const cache = perArticle;

    // Keep finished paragraphs; everything else is simplified (again).
    const kept: States = {};
    for (const [index, state] of Object.entries(cache.get(runKey) ?? {})) {
      if (state.status === 'done') kept[Number(index)] = state;
    }
    cache.set(runKey, kept);
    setStates(kept);

    const queue = startSimplifyQueue({
      texts: article.blocks.map((block) => block.text),
      indices: indices.filter((index) => kept[index] === undefined),
      concurrency,
      run: async (text, signal, onText) => {
        const current = providerRef.current;
        if (!current) throw new DOMException('No provider', 'AbortError');
        const result = await simplifyParagraph(current, text, { level, language: targetLanguage, onText, signal });
        return result.text;
      },
      onChange: (index, state) => {
        const next = { ...cache.get(runKey), [index]: state };
        cache.set(runKey, next);
        setStates(next);
      },
    });
    queueRef.current = queue;
    return () => queue.cancel();
  }, [article, runKey, indices, level, targetLanguage, concurrency]);

  return {
    states,
    indices,
    provider,
    retry: (index) => queueRef.current?.retry(index),
    retryFailed: () => queueRef.current?.retryFailed(),
  };
}
