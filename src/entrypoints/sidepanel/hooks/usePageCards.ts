import { useCallback, useEffect, useRef, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { isSimplifiable } from '@/lib/extract/paragraphs';
import { classifyScriptError } from '@/lib/extract/read-page';
import type { Article } from '@/lib/extract/types';
import { PAGE_CARDS_PORT, isPageToPanel, type CardContent, type CardHelp, type PanelToPage } from '@/lib/page-cards/protocol';
import { phraseLabel, sentenceSpanAt, sentenceAt, wordAt } from '@/lib/phrases/locate';
import type { Settings } from '@/lib/settings/schema';
import type { TranslationState } from '@/lib/translate/chrome-translator';
import type { PhraseHelp, PhraseState } from './usePhraseHelp';
import type { Simplification } from './useSimplification';

/** The word the reader clicked in the open card. */
interface CardClick {
  index: number;
  /** The text it was clicked in: a new level gives a new text, and the click is forgotten. */
  text: string;
  offset: number;
  word: string;
  /** A lookup that names this word was sent. */
  asked: boolean;
}

export type PageCardsStatus =
  | { kind: 'off' }
  | { kind: 'starting' }
  | { kind: 'on'; found: number; total: number }
  | { kind: 'error'; message: string };

export interface PageCards {
  /** False for pasted text: there is no page to show cards on. */
  available: boolean;
  status: PageCardsStatus;
  start: () => void;
  stop: () => void;
}

/**
 * Shows a paragraph's simplified text in a card on the page itself.
 * The panel keeps doing the work (model, consent, budget); the script in the
 * page (src/entrypoints/page-cards.ts) only shows what this hook sends it.
 *
 * @param blockedReason Why nothing is simplified right now, or null.
 */
export function usePageCards(
  article: Article | null,
  simplification: Simplification,
  settings: Settings,
  phraseHelp: PhraseHelp,
  blockedReason: string | null,
): PageCards {
  const [status, setStatus] = useState<PageCardsStatus>({ kind: 'off' });
  const portRef = useRef<Browser.runtime.Port | null>(null);
  const openRef = useRef<number | null>(null);
  const lastSentRef = useRef('');
  const clickRef = useRef<CardClick | null>(null);
  const latest = useRef({ article, simplification, settings, phraseHelp, blockedReason });
  latest.current = { article, simplification, settings, phraseHelp, blockedReason };

  const post = (port: Browser.runtime.Port, message: PanelToPage) => {
    try {
      port.postMessage(message);
    } catch {
      // The page went away; onDisconnect cleans up.
    }
  };

  /** Sends the open card's content, when it changed. */
  const push = useCallback(() => {
    const port = portRef.current;
    const index = openRef.current;
    const now = latest.current;
    if (!port || index === null || !now.article) return;
    const content = cardContent(index, now.simplification, now.settings, now.blockedReason, now.simplification.pickRefusal(index));
    if (content.kind === 'done' && now.phraseHelp.available) {
      const click = clickRef.current?.index === index && clickRef.current.text === content.text ? clickRef.current : null;
      const state = now.phraseHelp.get(content.text);
      // The first lookup did not cover the clicked word: ask once more, naming it.
      if (click && !click.asked && state?.status === 'done' && phraseIndexAt(state.phrases, click.offset) < 0) {
        click.asked = true;
        now.phraseHelp.analyze(content.text, click.offset);
        return;
      }
      const sentence = click ? sentenceAt(content.text, click.offset) : '';
      content.help = cardHelp(
        content.text,
        state,
        click,
        now.settings.helpLanguage,
        sentence ? now.phraseHelp.sentences?.get(sentence) : undefined,
      );
    }
    const message: PanelToPage = { type: 'card', index, label: cardLabel(now.settings, now.simplification), content };
    const serialized = JSON.stringify(message);
    if (serialized === lastSentRef.current) return;
    lastSentRef.current = serialized;
    post(port, message);
  }, []);

  // Every new state of the paragraph (waiting, done, error) reaches the card.
  useEffect(push);

  const stop = useCallback(() => {
    const port = portRef.current;
    portRef.current = null;
    openRef.current = null;
    clickRef.current = null;
    latest.current.simplification.focus(null);
    if (port) {
      post(port, { type: 'off' });
      port.disconnect();
    }
    setStatus({ kind: 'off' });
  }, []);

  // Another article, or the panel closes: the page goes back to normal.
  useEffect(() => stop, [article, stop]);

  const start = useCallback(() => {
    const current = latest.current.article;
    const tabId = current?.tabId;
    const url = current?.url;
    if (!current || tabId === undefined || !url) return;
    setStatus({ kind: 'starting' });
    void (async () => {
      try {
        await browser.scripting.executeScript({ target: { tabId }, files: ['/page-cards.js'] });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setStatus({
          kind: 'error',
          message:
            classifyScriptError(message) === 'no-access'
              ? 'ReadDial may only work on this page right after a click on its toolbar button. Click it, then try again.'
              : `ReadDial could not add cards to this page. (${message})`,
        });
        return;
      }
      if (latest.current.article !== current) return;
      portRef.current?.disconnect();
      const port = browser.tabs.connect(tabId, { name: PAGE_CARDS_PORT });
      portRef.current = port;
      lastSentRef.current = '';
      const paragraphs = current.blocks
        .map((block, index) => ({ index, kind: block.kind, text: block.text }))
        // A short sentence is not simplified; on the page it stays as it is.
        .filter(isSimplifiable)
        .map(({ index, text }) => ({ index, text }));

      port.onMessage.addListener((message: unknown) => {
        if (portRef.current !== port || !isPageToPanel(message)) return;
        const now = latest.current.simplification;
        switch (message.type) {
          case 'ready':
            setStatus({ kind: 'on', found: message.found, total: paragraphs.length });
            break;
          case 'stale':
            portRef.current = null;
            port.disconnect();
            setStatus({ kind: 'error', message: 'This tab shows another page now. Read it first, then try again.' });
            break;
          case 'open':
            openRef.current = message.index;
            clickRef.current = null;
            lastSentRef.current = '';
            now.focus(message.index);
            push();
            break;
          case 'pick': {
            const index = now.pick(message.text);
            if (index < 0) return;
            openRef.current = index;
            clickRef.current = null;
            lastSentRef.current = '';
            // First the index, so the page knows that the card after it is for this text.
            post(port, { type: 'picked', text: message.text, index });
            now.focus(index);
            push();
            break;
          }
          case 'retry':
            now.retry(message.index);
            break;
          case 'word':
            onWord(message.index, message.offset);
            break;
          case 'closed':
            openRef.current = null;
            clickRef.current = null;
            now.focus(null);
            break;
        }
      });
      port.onDisconnect.addListener(() => {
        // The tab was closed or went to another page.
        if (portRef.current !== port) return;
        portRef.current = null;
        openRef.current = null;
        latest.current.simplification.focus(null);
        setStatus({ kind: 'off' });
      });
      post(port, { type: 'init', url, blocks: paragraphs });
    })();
  }, [push]);

  /** A click on a word in the card: show its phrase, or look the paragraph up. */
  function onWord(index: number, offset: number) {
    const now = latest.current;
    const state = now.simplification.states[index];
    if (index !== openRef.current || state?.status !== 'done' || !now.phraseHelp.available) return;
    const text = state.text;
    const word = wordAt(text, offset);
    if (!word) return;
    const phrases = now.phraseHelp.get(text);
    const known = phrases ? phraseIndexAt(phrases.phrases, word.start) >= 0 : false;
    // While a lookup of the whole paragraph is on its way, wait for it first.
    const waiting = phrases?.status === 'loading';
    clickRef.current = { index, text, offset: word.start, word: word.word, asked: !known && !waiting };
    if (!known && !waiting) now.phraseHelp.analyze(text, word.start);
    now.phraseHelp.sentences?.translate(sentenceAt(text, word.start));
    push();
  }

  return {
    available: article?.source === 'page' && article.tabId !== undefined && article.url !== null,
    status,
    start,
    stop,
  };
}

function cardLabel(settings: Settings, simplification: Simplification): string {
  const where = simplification.provider?.sendsTextOffDevice ? 'cloud' : 'on this computer';
  return `ReadDial · ${settings.level} · ${where}`;
}

/** What the card shows for one paragraph. Pure, so it is unit-tested. */
export function cardContent(
  index: number,
  simplification: Pick<Simplification, 'states' | 'indices' | 'provider'>,
  settings: Pick<Settings, 'targetLanguage' | 'limits'>,
  blockedReason: string | null,
  /** For a text the reader picked on the page: why it is not simplified, or null. */
  pickRefusal?: string | null,
): CardContent {
  if (!simplification.provider) {
    return { kind: 'not-simplified', reason: blockedReason ?? 'Nothing is simplified right now.' };
  }
  if (typeof pickRefusal === 'string') return { kind: 'not-simplified', reason: pickRefusal };
  if (pickRefusal === undefined && !simplification.indices.includes(index)) {
    return {
      kind: 'not-simplified',
      reason: `Only the first ${settings.limits.maxParagraphsPerPage} paragraphs of a page are simplified. You can raise this in Settings.`,
    };
  }
  const state = simplification.states[index];
  switch (state?.status) {
    case 'done':
      return {
        kind: 'done',
        text: state.text,
        lang: settings.targetLanguage,
        help: null,
      };
    case 'error':
      return { kind: 'error', message: state.message };
    default:
      return { kind: 'waiting' };
  }
}

function phraseIndexAt(phrases: { spans: { start: number; end: number }[] }[], offset: number): number {
  return phrases.findIndex((phrase) => phrase.spans.some((span) => offset >= span.start && offset < span.end));
}

/** Phrase help for the card, from the panel's phrase help state. Pure, so it is unit-tested. */
export function cardHelp(
  text: string,
  state: PhraseState | undefined,
  click: Pick<CardClick, 'offset' | 'word' | 'asked'> | null,
  helpLanguage: string,
  translation: TranslationState | undefined,
): CardHelp {
  const phrases = state?.phrases ?? [];
  const help: CardHelp = {
    helpLanguage,
    phrases: phrases.map((phrase) => phrase.spans.map(({ start, end }) => ({ start, end }))),
    active: null,
    looking: state?.status === 'loading',
  };
  if (state?.status === 'error') help.message = state.message;
  if (!click) return help;

  const active = phraseIndexAt(phrases, click.offset);
  const phrase = phrases[active];
  const range = sentenceSpanAt(text, phrase?.spans[0]?.start ?? click.offset);
  if (range) help.sentenceRange = range;
  if (phrase) {
    help.active = active;
    help.details = {
      words: phraseLabel(text, phrase.spans),
      ...(phrase.lemma ? { lemma: phrase.lemma } : {}),
      meaning: phrase.meaning,
      ...(phrase.explanation ? { explanation: phrase.explanation } : {}),
    };
  } else if (state?.status === 'done' && click.asked) {
    help.message = `No explanation was found for “${click.word}”.`;
  }
  if (translation?.status === 'done') help.sentence = { text: translation.text };
  else if (translation) help.sentence = { progress: describeTranslation(translation) };
  return help;
}

function describeTranslation(state: Exclude<TranslationState, { status: 'done' }>): string {
  switch (state.status) {
    case 'preparing':
      return state.progress === undefined
        ? 'Getting the translator ready…'
        : `Chrome is downloading the languages, only this once… ${Math.round(state.progress * 100)}%`;
    case 'translating':
      return 'Translating the sentence…';
    case 'error':
      return 'Chrome could not translate this sentence.';
  }
}
