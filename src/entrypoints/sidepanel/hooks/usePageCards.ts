import { useCallback, useEffect, useRef, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { isSimplifiable } from '@/lib/extract/paragraphs';
import { classifyScriptError } from '@/lib/extract/read-page';
import type { Article } from '@/lib/extract/types';
import { PAGE_CARDS_PORT, isPageToPanel, type CardContent, type CardHelp, type PanelToPage } from '@/lib/page-cards/protocol';
import { cardHelp, originalWordHelp, phraseIndexAt } from '@/lib/page-cards/help';
import { sentenceAt, wordAt } from '@/lib/phrases/locate';
import type { ReadingSettings } from '@/lib/settings/schema';
import { uiText } from '@/lib/i18n';
import type { PhraseHelp } from './usePhraseHelp';
import type { Simplification } from './useSimplification';

export { cardHelp };

/** The word the reader clicked in the open card, or in its original paragraph on the page. */
interface CardClick {
  index: number;
  /** The card's text at the click: a new level gives a new text, and the click is forgotten. */
  card: string;
  /** The text it was clicked in: the card's, or with `original` the paragraph's original text. */
  text: string;
  original: boolean;
  offset: number;
  word: string;
  /** A lookup that names this word was sent. */
  asked: boolean;
  /** Its phrase went in the word notebook already. */
  saved?: boolean;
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
  settings: ReadingSettings,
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
      const click = clickRef.current?.index === index && clickRef.current.card === content.text ? clickRef.current : null;
      const cardState = now.phraseHelp.get(content.text);
      // The text the word was clicked in: the card's, or the original paragraph's on the page.
      const state = click ? now.phraseHelp.get(click.text) : cardState;
      // The first lookup did not cover the clicked word: ask once more, naming it.
      if (click && !click.asked && state?.status === 'done' && phraseIndexAt(state.phrases, click.offset) < 0) {
        click.asked = true;
        now.phraseHelp.analyze(click.text, click.offset);
        return;
      }
      const sentence = click ? sentenceAt(click.text, click.offset) : '';
      const translation = sentence ? now.phraseHelp.sentences?.get(sentence) : undefined;
      const helpLanguage = now.settings.helpLanguage;
      let shownIndex: number | null;
      if (click?.original) {
        const clicked = cardHelp(click.text, state, click, helpLanguage, translation);
        content.help = originalWordHelp(cardHelp(content.text, cardState, null, helpLanguage, undefined), clicked);
        shownIndex = clicked.active;
      } else {
        content.help = cardHelp(content.text, cardState, click, helpLanguage, translation);
        shownIndex = content.help.active;
      }
      // The card now shows the clicked phrase's meaning: once per click into the notebook.
      const shown = shownIndex === null ? undefined : state?.phrases[shownIndex];
      if (click && shown && !click.saved) {
        click.saved = true;
        now.phraseHelp.opened(click.text, shown);
      }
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
              ? uiText().card.noAccess
              : uiText().card.couldNotAdd(message),
        });
        return;
      }
      if (latest.current.article !== current) return;
      // Turned off first, so the page does not take the end of this connection for a closed panel.
      if (portRef.current) {
        post(portRef.current, { type: 'off' });
        portRef.current.disconnect();
      }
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
            setStatus({ kind: 'error', message: uiText().card.otherPage });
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
          case 'reached':
            // The reader scrolls on the page, not in the panel: the local model follows there too.
            now.reach(message.index);
            break;
          case 'word':
            onWord(message.index, message.offset, message.original === true);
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
      // The page's language: when the panel closes, the page's cards go on without it in this language.
      post(port, { type: 'init', url, blocks: paragraphs, language: latest.current.settings.language });
    })();
  }, [push]);

  /**
   * A click on a word in the card, or once the card shows its simplified text
   * on a word in the original paragraph on the page: show its phrase, or look
   * up the text it was clicked in. The original text is another text with its
   * own phrases, so the two are looked up and kept apart.
   */
  function onWord(index: number, offset: number, original: boolean) {
    const now = latest.current;
    const state = now.simplification.states[index];
    if (index !== openRef.current || state?.status !== 'done' || !now.phraseHelp.available) return;
    const text = original ? now.simplification.textAt(index) : state.text;
    if (text === undefined) return;
    const word = wordAt(text, offset);
    if (!word) return;
    const phrases = now.phraseHelp.get(text);
    const known = phrases ? phraseIndexAt(phrases.phrases, word.start) >= 0 : false;
    // While a lookup of the whole paragraph is on its way, wait for it first.
    const waiting = phrases?.status === 'loading';
    clickRef.current = {
      index,
      card: state.text,
      text,
      original,
      offset: word.start,
      word: word.word,
      asked: !known && !waiting,
    };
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

function cardLabel(settings: ReadingSettings, simplification: Simplification): string {
  const t = uiText();
  return t.card.label(settings.level, simplification.provider?.sendsTextOffDevice ? t.card.cloud : t.card.onThisComputer);
}

/** What the card shows for one paragraph. Pure, so it is unit-tested. */
export function cardContent(
  index: number,
  simplification: Pick<Simplification, 'states' | 'indices' | 'provider'>,
  settings: Pick<ReadingSettings, 'language' | 'limits'>,
  blockedReason: string | null,
  /** For a text the reader picked on the page: why it is not simplified, or null. */
  pickRefusal?: string | null,
): CardContent {
  if (!simplification.provider) {
    return { kind: 'not-simplified', reason: blockedReason ?? uiText().card.nothingSimplified };
  }
  if (typeof pickRefusal === 'string') return { kind: 'not-simplified', reason: pickRefusal };
  if (pickRefusal === undefined && !simplification.indices.includes(index)) {
    return {
      kind: 'not-simplified',
      reason: uiText().card.firstParagraphs(settings.limits.maxParagraphsPerPage),
    };
  }
  const state = simplification.states[index];
  switch (state?.status) {
    case 'done':
      return {
        kind: 'done',
        text: state.text,
        lang: settings.language,
        help: null,
      };
    case 'error':
      return { kind: 'error', message: state.message, ...(state.credits && { credits: true }) };
    default:
      return { kind: 'waiting' };
  }
}
