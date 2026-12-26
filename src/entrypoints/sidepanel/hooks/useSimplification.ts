import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Article } from '@/lib/extract/types';
import { keepAnswer, keptAnswer } from '@/lib/page-cards/kept-answers';
import { pickIndex, pickRefusal } from '@/lib/page-cards/picks';
import { NOTHING_SENT, type SentText } from '@/lib/providers/counting-provider';
import { panelInFront } from '@/lib/panel-tab';
import { createGuardedProvider } from '@/lib/providers/guarded-provider';
import { cloudSource } from '@/lib/settings/cloud-sites';
import type { ChatProvider } from '@/lib/providers/types';
import { activeModelKey, runsOnDevice, type ReadingSettings } from '@/lib/settings/schema';
import { promptVersionFor } from '@/lib/simplify/prompts';
import {
  LOCAL_AHEAD_PARAGRAPHS,
  SIMPLIFY_CONCURRENCY,
  paragraphLimit,
  readingOrder,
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
  /** What left the device for this article: simplifying and phrase help together. */
  sent: SentText;
  retry: (index: number) => void;
  retryFailed: () => void;
  /** Tells which paragraphs are on screen: those are simplified next. */
  prioritize: (indices: number[]) => void;
  /**
   * The reader got to this block (scrolled to it on the page, or asked for
   * it): the local model works a few paragraphs ahead of it.
   */
  reach: (index: number) => void;
  /** The index of a text the reader picked on the page. Only `focus` has it simplified. */
  pick: (text: string) => number;
  /** The original text at `index`: an article block, or after them a text the reader picked. */
  textAt: (index: number) => string | undefined;
  /** For a picked text: why it is not simplified, or null. Undefined for the article's own blocks. */
  pickRefusal: (index: number) => string | null | undefined;
  /** The paragraph or picked text the reader asked about on the page (a card), or null: it goes first of all. */
  focus: (index: number | null) => void;
  /** The reader asked for this paragraph in the panel: it starts at once if it is still waiting. */
  startNow: (index: number) => void;
  /** The reader paused simplifying this article (see SimplifyQueue.pause). The next article starts again. */
  paused: boolean;
  pause: () => void;
  resume: () => void;
}

/**
 * Simplifies the article's paragraphs at the chosen level as soon as it is
 * shown. Results are kept per level and model, so switching back to a level
 * shows them again without new requests.
 */
export function useSimplification(
  article: Article | null,
  settings: ReadingSettings,
  /** Of the chosen provider (see settings/credential.ts). */
  credential: string,
  enabled: boolean,
  /** The reader chose "Simplify anyway": texts picked on the page are not checked for their language either. */
  anyLanguage = false,
): Simplification {
  const [states, setStates] = useState<States>({});
  const queueRef = useRef<SimplifyQueue | null>(null);
  // Paused for this article only; a new queue for it (another level) starts paused too.
  const [pausedFor, setPausedFor] = useState<Article | null>(null);
  const paused = article !== null && pausedFor === article;
  // In a tab the reader left, the local model does nothing ahead: the graphics
  // card is for the tab in front, which may have a panel of its own. What the
  // reader asked for is still finished. It goes on when the reader is back.
  const inFront = useSyncExternalStore(panelInFront.subscribe, panelInFront.get);
  const held = paused || (!inFront && runsOnDevice(settings));
  const pausedRef = useRef(held);
  pausedRef.current = held;
  // The paragraphs on screen, so a new queue (another level) starts there too,
  // and the furthest one the reader reached, for the local model's work ahead.
  const onScreenRef = useRef<{ article: Article | null; indices: number[]; reached: number }>({
    article: null,
    indices: [],
    reached: -1,
  });
  const focusRef = useRef<{ article: Article | null; index: number | null }>({ article: null, index: null });
  const cacheRef = useRef(new WeakMap<Article, Map<string, States>>());
  // Texts picked on the page, per article; their indices follow the article's blocks.
  const picksRef = useRef(new WeakMap<Article, string[]>());
  const [sent, setSent] = useState<{ article: Article | null; total: SentText }>({ article, total: NOTHING_SENT });
  // A new article starts at zero.
  if (sent.article !== article) setSent({ article, total: NOTHING_SENT });
  const countSent = ({ requests, characters }: SentText) =>
    setSent((previous) =>
      previous.article === article
        ? {
            article,
            total: { requests: previous.total.requests + requests, characters: previous.total.characters + characters },
          }
        : previous,
    );

  // Read again right before each request leaves the device: a Forget, or
  // another provider or key, stops requests that are already on their way.
  const sending = { enabled, article, model: activeModelKey(settings), credential, limits: settings.limits };
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  const mayStillSend = () => {
    const now = sendingRef.current;
    return now.enabled && now.article === article && now.model === sending.model && now.credential === credential;
  };

  const source = article ? cloudSource(article) : null;
  const site = source?.kind === 'site' ? source.site : null;
  // Rebuilt on every render, so a new key or new limits apply at once,
  // also to retries of a queue that is already running.
  const provider = enabled
    ? createGuardedProvider(settings, credential, {
        onSend: countSent,
        mayStillSend,
        // A paragraph can take a second request: a limit changed in between counts for it.
        getLimits: () => sendingRef.current.limits,
        site: site ?? undefined,
      })
    : null;
  const providerRef = useRef(provider);
  providerRef.current = provider;

  // Texts picked on the page have their own limit, with both models.
  const maxParagraphs = settings.limits.maxParagraphsPerPage;
  // The cloud does the first paragraphs of a page; the local model all of them, a few ahead of the reader.
  const pageLimit = paragraphLimit(settings.provider, settings.limits);
  const ahead = runsOnDevice(settings) ? LOCAL_AHEAD_PARAGRAPHS : undefined;
  const indices = useMemo(
    () => (article ? simplifiableIndices(article.blocks, pageLimit) : []),
    [article, pageLimit],
  );
  const { level, language, readingLanguages } = settings;
  const promptVersion = promptVersionFor(settings.provider);
  const runKey = enabled ? `${language}|${level}|${activeModelKey(settings)}|${promptVersion}` : null;
  // A local model writes one answer at a time, so a second request would only wait.
  const concurrency = runsOnDevice(settings) ? 1 : SIMPLIFY_CONCURRENCY;
  // Another key starts over what is not finished: requests with the old key
  // stop, and paragraphs that key could not do get a new try. A local model has no key.
  const runCredential = runsOnDevice(settings) ? '' : credential;

  const picksOf = (forArticle: Article): string[] => {
    let picks = picksRef.current.get(forArticle);
    if (!picks) {
      picks = [];
      picksRef.current.set(forArticle, picks);
    }
    return picks;
  };
  const refusalOf = (index: number): string | null | undefined => {
    if (!article || index < article.blocks.length) return undefined;
    const before = index - article.blocks.length;
    const text = picksOf(article)[before];
    return text === undefined ? undefined : pickRefusal(text, before, { readingLanguages, maxPerPage: maxParagraphs, anyLanguage });
  };
  /** The reader got to the article's block at `index` (not a picked text, whose index comes after the blocks). */
  const reach = (index: number) => {
    if (!article || index < 0 || index >= article.blocks.length) return;
    const now = onScreenRef.current.article === article ? onScreenRef.current : { article, indices: [], reached: -1 };
    if (index <= now.reached) return;
    onScreenRef.current = { ...now, reached: index };
    queueRef.current?.reach(index);
  };
  /** Simplifies a picked text, unless that was done, is on its way, failed (Retry) or is not allowed. */
  const simplifyPick = (index: number) => {
    if (!article || runKey === null || refusalOf(index) !== null) return;
    if (cacheRef.current.get(article)?.get(runKey)?.[index] !== undefined) return;
    queueRef.current?.add(index, picksOf(article)[index - article.blocks.length] as string);
  };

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
    // For the answers kept in storage.session, by the small window and by this panel (see kept-answers.ts).
    const runSettings = settings;

    // Keep finished paragraphs; everything else is simplified (again).
    const kept: States = {};
    for (const [index, state] of Object.entries(cache.get(runKey) ?? {})) {
      if (state.status === 'done') kept[Number(index)] = state;
    }
    cache.set(runKey, kept);
    setStates(kept);

    const queue = startSimplifyQueue({
      texts: article.blocks.map((block) => block.text),
      indices: withFocusFirst(
        readingOrder(
          indices.filter((index) => kept[index] === undefined),
          onScreenRef.current.article === article ? onScreenRef.current.indices : [],
        ),
        focusRef.current.article === article ? focusRef.current.index : null,
      ),
      concurrency,
      paused: pausedRef.current,
      ahead,
      reached: onScreenRef.current.article === article ? onScreenRef.current.reached : -1,
      // No streaming: the original stays readable until the whole simplified
      // paragraph replaces it, so the text does not change while it is read.
      run: async (text, signal, _onText, priority) => {
        const current = providerRef.current;
        if (!current) throw new DOMException('No provider', 'AbortError');
        // Done in the small window before the panel opened: shown at once, nothing sent again.
        const kept = site === null ? null : await keptAnswer(runSettings, site, text).catch(() => null);
        if (kept !== null) return kept;
        const result = await simplifyParagraph(current, text, {
          level,
          language,
          promptVersion,
          signal,
          priority,
        });
        // Kept for the cards on the page once the panel closes, and for the small window.
        // Not a stopped answer (it may be half a text), not pasted text (no site).
        if (site !== null && !signal.aborted) {
          await keepAnswer(runSettings, site, text, result.text).catch(() => {});
        }
        return result.text;
      },
      onChange: (index, state) => {
        const next = { ...cache.get(runKey), [index]: state };
        cache.set(runKey, next);
        setStates(next);
      },
    });
    queueRef.current = queue;
    // Another level or model while a picked text's card is open: that one again, the other picks when opened.
    if (focusRef.current.article === article && focusRef.current.index !== null) simplifyPick(focusRef.current.index);
    return () => queue.cancel();
  }, [article, runKey, runCredential, indices, level, language, concurrency, promptVersion, site, ahead]);

  useEffect(() => {
    if (held) queueRef.current?.pause();
    else queueRef.current?.resume();
  }, [held]);

  return {
    states,
    indices,
    provider,
    sent: sent.article === article ? sent.total : NOTHING_SENT,
    retry: (index) => queueRef.current?.retry(index),
    retryFailed: () => queueRef.current?.retryFailed(),
    prioritize: (onScreen) => {
      const before = onScreenRef.current.article === article ? onScreenRef.current.reached : -1;
      onScreenRef.current = { article, indices: onScreen, reached: Math.max(before, ...onScreen) };
      queueRef.current?.prioritize(onScreen);
      const focused = focusRef.current;
      if (focused.article === article && focused.index !== null) queueRef.current?.moveToFront(focused.index);
    },
    reach,
    focus: (index) => {
      focusRef.current = { article, index };
      if (index === null) return;
      if (refusalOf(index) === undefined) queueRef.current?.startNow(index);
      else simplifyPick(index);
      // A paragraph the reader opens on the page was reached: the work goes on after it.
      reach(index);
    },
    pick: (text) => (article ? pickIndex(article.blocks, indices, picksOf(article), text) : -1),
    textAt: (index) =>
      !article || index < 0
        ? undefined
        : index < article.blocks.length
          ? article.blocks[index]?.text
          : picksOf(article)[index - article.blocks.length],
    pickRefusal: refusalOf,
    startNow: (index) => {
      queueRef.current?.startNow(index);
      reach(index);
    },
    paused,
    pause: () => {
      setPausedFor(article);
      queueRef.current?.pause();
    },
    resume: () => {
      setPausedFor(null);
      queueRef.current?.resume();
    },
  };
}

function withFocusFirst(order: number[], focus: number | null): number[] {
  if (focus === null || !order.includes(focus)) return order;
  return [focus, ...order.filter((index) => index !== focus)];
}
