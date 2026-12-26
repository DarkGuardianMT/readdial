// Help on the page itself. Injected into the current tab only together with an
// article the panel read there (the reader can turn it off in the panel), or by
// "Simplify this page" in the small window; never registered as a content
// script. It marks the paragraphs the panel read and, on a click, shows a card
// under the paragraph with its simplified text. Other text on the page can be
// clicked too; the panel then simplifies it under the same rules. The model,
// consent and budget all stay in the side panel, or without the panel in the
// background script (src/lib/page-cards/background-cards.ts); this script only
// shows what they send.
// The page's own text is never changed, and the card lives in a shadow root so
// the site's styles cannot reach it.

import { browser, type Browser } from 'wxt/browser';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { INTERACTIVE, pickableElement, pickedText, textElements } from '@/lib/page-cards/elements';
import { googleTranslateTitle, googleTranslateUrl, translatesTo } from '@/lib/translate/google-link';
import { ERROR_LINKS } from '@/lib/providers/errors';
import { setUiLanguage, uiText } from '@/lib/i18n';
import { TEXT_SCALE, type PageLanguage, type Settings, type Theme } from '@/lib/settings/schema';
import { loadSettings, watchSettings } from '@/lib/settings/storage';
import { matchBlocks } from '@/lib/page-cards/match';
import {
  PAGE_CARDS_BACKGROUND_PORT,
  PAGE_CARDS_PORT,
  isBackgroundCardsCommand,
  isPanelToPage,
  type CardContent,
  type CardHelp,
  type PageToPanel,
} from '@/lib/page-cards/protocol';
import { tokenize, type Span } from '@/lib/phrases/locate';
import { knownOffset, pageRange, pageSpans, pageWordAt, pairWords } from '@/lib/page-cards/original-words';

const MARK = 'data-readdial-block';
const OPEN = 'data-readdial-open';
/** On the text under the mouse that the panel did not read but that can be clicked too. */
const PICK = 'data-readdial-pick';
/**
 * Shading of the clicked sentence and phrase in the original paragraph on the
 * page. A CSS highlight: the page's own text and elements stay as they are.
 */
const SENTENCE_SHADE = 'readdial-sentence';
const PHRASE_SHADE = 'readdial-phrase';

/**
 * Tells a script left over from before an update of ReadDial that a new one is
 * here. An event on the page: the two do not share a `window` they can both use.
 */
const REPLACED = 'readdial-cards-replaced';

/**
 * Whether this script can still reach ReadDial. After an update (or a reload,
 * or removing ReadDial) scripts on open pages go on without it: every call to
 * the extension fails, for good.
 */
function reachesReadDial(): boolean {
  try {
    return browser.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

/** For cleaning up: a call to the extension that may fail once it was updated. */
function quietly(call: () => void): void {
  try {
    call();
  } catch {
    // Nothing to clean up there any more.
  }
}

interface Instance {
  stop(): void;
  /** Turns the help on without the side panel, if this is still the page at `url`. */
  startBackground(url: string): boolean;
  /** Without the side panel: marks the article's paragraphs the local model works through; returns how many were found. */
  markBackground(blocks: { index: number; text: string }[]): number;
}

declare global {
  interface Window {
    __readdialPageCards?: Instance;
  }
}

export default defineUnlistedScript(() => {
  // Injected again (the reader turned it off and on, or ReadDial was updated): start clean.
  quietly(() => window.__readdialPageCards?.stop());
  document.dispatchEvent(new Event(REPLACED));
  // The card's host is made now, so the settings below can set its text size.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;top:0;left:0;z-index:2147483647;';
  /** The reader's colours: "auto" follows the page (see cardIsDark). */
  let theme: Theme = 'auto';
  // The card speaks the reader's language and shows the text at the reader's size and colours.
  const followSettings = (settings: Settings) => {
    setUiLanguage(settings.helpLanguage);
    host.style.setProperty('--text-scale', String(TEXT_SCALE[settings.textSize]));
    theme = settings.theme;
    // An open card changes at once when the reader presses the colour button in the panel.
    if (host.isConnected) card.classList.toggle('dark', cardIsDark(theme));
  };
  void loadSettings().then(followSettings, () => {});
  const unwatchSettings = watchSettings(followSettings);
  let port: Browser.runtime.Port | null = null;
  /** Working without the side panel, with the background script. */
  let background = false;
  let backgroundPort: Browser.runtime.Port | null = null;
  /**
   * The side panel's help is on here (its 'init' matched this page), in this
   * language. If the panel's connection ends without an 'off' first, the panel
   * closed: the background script then keeps the help on (see keepWithoutPanel).
   */
  let panelHelp: { language?: PageLanguage } | null = null;

  const onConnect = (incoming: Browser.runtime.Port) => {
    if (incoming.name !== PAGE_CARDS_PORT) return;
    port?.disconnect();
    panelHelp = null;
    // The side panel takes over from the background script.
    stopBackground();
    cleanUp();
    port = incoming;
    incoming.onMessage.addListener(handle);
    incoming.onDisconnect.addListener(() => {
      if (port !== incoming) return;
      port = null;
      cleanUp();
      // A deliberate stop sends 'off' first; a closing panel cannot (its React cleanups do not run).
      const kept = panelHelp;
      panelHelp = null;
      if (kept) keepWithoutPanel(kept.language);
    });
  };
  browser.runtime.onConnect.addListener(onConnect);

  /** ReadDial was updated and this script cannot reach it any more: said once, then the page is left alone. */
  let retired = false;

  function retire() {
    retired = true;
    const updated = uiText().card.updated;
    // The simplified text stays readable; the word clicked in it gets the message.
    if (shown?.kind === 'done' && shown.help) {
      const { helpLanguage, phrases } = shown.help;
      render({ ...shown, help: { helpLanguage, phrases, active: null, looking: false, message: updated } });
    } else render({ kind: 'not-simplified', reason: updated });
    unmark();
  }

  const send = (message: PageToPanel) => {
    if (retired) return;
    if (!reachesReadDial()) {
      // Only an answer to a click: scrolling or closing a card says nothing.
      if (openElement && ['pick', 'open', 'retry', 'word'].includes(message.type)) retire();
      return;
    }
    if (!background) {
      port?.postMessage(message);
      return;
    }
    // The background script keeps no open card: it only answers texts to simplify and words to explain.
    const answered = ['pick', 'open', 'retry', 'word', 'reached'];
    if (!answered.includes(message.type)) return;
    try {
      backgroundConnection().postMessage(message);
    } catch {
      // Chrome ended the background script a moment ago: connect again.
      backgroundPort = null;
      backgroundConnection().postMessage(message);
    }
  };

  /** Chrome ends an idle background script, and its connections, so a new click connects again. */
  function backgroundConnection(): Browser.runtime.Port {
    if (backgroundPort) return backgroundPort;
    const opened = browser.runtime.connect({ name: PAGE_CARDS_BACKGROUND_PORT });
    backgroundPort = opened;
    opened.onMessage.addListener(handle);
    opened.onDisconnect.addListener(() => {
      if (backgroundPort !== opened) return;
      backgroundPort = null;
      // A card still waiting gets no answer on this connection any more.
      if (!background || !openElement) return;
      if (shown?.kind === 'waiting') render({ kind: 'error', message: uiText().card.stopped });
      // Same for a word being looked up: a new click on it asks again.
      else if (shown?.kind === 'done' && shown.help?.looking) {
        render({
          ...shown,
          help: { ...shown.help, looking: false, message: uiText().card.stoppedWord },
        });
      }
    });
    return opened;
  }

  function stopBackground() {
    // Also the connection that asked to keep the help on (keepWithoutPanel).
    quietly(() => backgroundPort?.disconnect());
    backgroundPort = null;
    if (!background) return;
    background = false;
    cleanUp();
  }

  /**
   * The side panel closed while its help was on: the background script turns
   * the small window's help on in this tab, if the settings and the site's
   * consent allow it, so the simplified paragraphs stay a click away (they
   * were kept in storage.session). It injects this script again, which stops
   * this instance.
   */
  function keepWithoutPanel(language: PageLanguage | undefined) {
    try {
      backgroundConnection().postMessage({ type: 'keep', ...(language ? { language } : {}) } satisfies PageToPanel);
    } catch {
      // The extension was reloaded or removed: nothing to keep.
    }
  }

  const onCommand = (message: unknown) => {
    if (isBackgroundCardsCommand(message)) stopBackground();
  };
  browser.runtime.onMessage.addListener(onCommand);

  // --- Marks on the page ----------------------------------------------------

  const style = document.createElement('style');
  /** On a dark site the marks and the shading are a lighter indigo, so they show. */
  const pageRules = (dark: boolean) => {
    const indigo = dark ? '139, 140, 248' : '91, 91, 214';
    return `
    [${MARK}], [${PICK}] { cursor: pointer; }
    [${MARK}]:hover, [${PICK}]:hover { outline: 2px dashed rgba(${indigo}, 0.45); outline-offset: 3px; border-radius: 2px; }
    [${OPEN}] { outline: 2px solid rgba(${indigo}, 0.7); outline-offset: 3px; border-radius: 2px; }
    ::highlight(${SENTENCE_SHADE}) { background-color: rgba(${indigo}, ${dark ? 0.16 : 0.14}); }
    ::highlight(${PHRASE_SHADE}) { background-color: rgba(${indigo}, ${dark ? 0.38 : 0.32}); }
  `;
  };
  style.textContent = pageRules(false);
  let marked: Element[] = [];
  /**
   * The original texts the side panel or the background script knows, by
   * index: the article's paragraphs and the texts the reader picked. A word
   * clicked in the open paragraph is sent as a place in this text.
   */
  const originals = new Map<number, string>();

  function mark(blocks: { index: number; text: string }[]): number {
    unmark();
    for (const block of blocks) originals.set(block.index, block.text);
    const elements = textElements(document.body);
    const matches = matchBlocks(
      blocks,
      elements.map((element) => element.textContent ?? ''),
    );
    matches.forEach((index, position) => {
      const element = elements[position];
      if (index < 0 || !element) return;
      element.setAttribute(MARK, String(index));
      marked.push(element);
    });
    style.textContent = pageRules(pageIsDark());
    document.head.append(style);
    watchReach();
    return marked.length;
  }

  /**
   * Tells the side panel, or without it the background script, the furthest
   * marked paragraph the reader scrolled to on the page, so the local model
   * works a few paragraphs ahead of it and stops when the reader stops.
   */
  let reachObserver: IntersectionObserver | null = null;

  function watchReach() {
    reachObserver?.disconnect();
    if (typeof IntersectionObserver === 'undefined') return;
    let furthest = -1;
    let told = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number(entry.target.getAttribute(MARK));
          if (entry.isIntersecting && Number.isInteger(index)) furthest = Math.max(furthest, index);
        }
        // Once scrolling stops: a fast scroll sends one message, not many.
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (reachObserver !== observer || furthest <= told) return;
          told = furthest;
          send({ type: 'reached', index: furthest });
        }, 300);
      },
      // Half a screen below counts too, as in the side panel.
      { rootMargin: '0px 0px 50% 0px' },
    );
    reachObserver = observer;
    for (const element of marked) observer.observe(element);
  }

  function unmark() {
    reachObserver?.disconnect();
    reachObserver = null;
    for (const element of marked) {
      element.removeAttribute(MARK);
      element.removeAttribute(OPEN);
    }
    marked = [];
    hover(null);
    style.remove();
  }

  /** The text under the mouse that can be picked. */
  let hovered: Element | null = null;

  function hover(element: Element | null) {
    if (element === hovered) return;
    hovered?.removeAttribute(PICK);
    hovered = element;
    hovered?.setAttribute(PICK, '');
  }

  /** The text at `target` the reader can pick, when it is not one of the panel's paragraphs. */
  function pickAt(target: Element): Element | null {
    const element = pickableElement(target);
    // A hand over plain text means that the site does something itself on a click there.
    if (element && element !== hovered && getComputedStyle(element).cursor === 'pointer') return null;
    return element;
  }

  // --- The card ---------------------------------------------------------------

  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      /* Light by default; .dark follows the page, or the reader's colour choice (see cardIsDark). */
      .card {
        --fg: #1b1d22; --muted: #646a79; --soft: #8a90a0; --border: #e0e2e9; --accent: #5b5bd6; --bg: #ffffff;
        --help-bg: #f4f4fd; --help-border: #e4e4f8; --tint: rgba(91, 91, 214, 0.16); --sentence: rgba(91, 91, 214, 0.08);
        box-sizing: border-box;
        font: calc(15px * var(--text-scale, 1))/1.55 'Segoe UI Variable Text', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        color: var(--fg);
        background: var(--bg);
        border: 1px solid var(--border);
        border-left: 3px solid var(--accent);
        border-radius: 14px;
        box-shadow: 0 10px 30px rgba(20, 22, 40, 0.16);
        padding: 10px 14px 12px;
      }
      .card.dark {
        --fg: #e8eaf0; --muted: #a2a8b8; --soft: #7d8394; --border: #30343e; --accent: #8b8cf8; --bg: #1a1d23;
        --help-bg: #23263a; --help-border: #30344f; --tint: rgba(139, 140, 248, 0.25); --sentence: rgba(139, 140, 248, 0.14);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
      }
      .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .label { font-size: 12px; color: var(--soft); }
      .credit-link { display: block; margin: 6px 0 2px; color: var(--accent); font-size: 13px; }
      .close, .retry { font: inherit; font-size: 13px; background: none; border: none; color: var(--accent); cursor: pointer; padding: 2px 4px; }
      .close { font-size: 18px; line-height: 1; color: var(--soft); }
      .text { margin: 0; font-size: calc(15.5px * var(--text-scale, 1)); }
      .muted { color: var(--muted); margin: 0; }
      .text.clickable { cursor: pointer; }
      .phrase { text-decoration: underline dotted; text-decoration-color: var(--accent); text-underline-offset: 3px; }
      .phrase.active { background: var(--tint); border-radius: 4px; }
      .text:focus-visible { outline: 1px dashed var(--accent); outline-offset: 3px; }
      .cursor { outline: 2px solid var(--accent); outline-offset: 1px; border-radius: 2px; }
      /* The help on a word: a box of its own under the text, the meaning first of all. */
      .help { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--help-bg); border: 1px solid var(--help-border); }
      .help p { margin: 0; }
      .where { font-size: 12px; color: var(--soft); margin-bottom: 2px !important; }
      .words { font-size: calc(13.5px * var(--text-scale, 1)); font-weight: 650; color: var(--accent); }
      .lemma { color: var(--soft); font-weight: 400; }
      .meaning { font-size: calc(18px * var(--text-scale, 1)); font-weight: 650; line-height: 1.35; margin: 2px 0 4px !important; }
      .explanation { font-size: calc(14px * var(--text-scale, 1)); color: var(--muted); }
      .help .muted { font-size: calc(14px * var(--text-scale, 1)); }
      .sentence-label { margin-top: 10px !important; font-size: 12px; color: var(--soft); }
      .translation { margin-top: 3px !important; padding-left: 10px; border-left: 3px solid var(--accent); font-size: calc(15px * var(--text-scale, 1)); }
      .sentence { background: var(--sentence); border-radius: 2px; }
      .hint { font-size: 12px; color: var(--soft); margin: 8px 0 0; }
      .help .links { margin: 10px 0 0; }
      .translate-link { font-size: 12.5px; color: var(--soft); text-decoration: underline dotted; text-underline-offset: 3px; }
      .translate-link:hover { color: var(--accent); }
    </style>
    <div class="card" role="dialog" aria-label="ReadDial">
      <div class="top"><span class="label"></span><button class="close" type="button" aria-label="Close">&times;</button></div>
      <div class="body"></div>
    </div>`;
  const card = shadow.querySelector('.card') as HTMLDivElement;
  const label = shadow.querySelector('.label') as HTMLSpanElement;
  const body = shadow.querySelector('.body') as HTMLDivElement;
  const closeButton = shadow.querySelector('.close') as HTMLButtonElement;
  closeButton.addEventListener('click', () => closeCard());

  let openIndex: number | null = null;
  /** The word the keyboard cursor is on in the card's text (its start offset). */
  let cursorStart: number | null = null;
  let openElement: Element | null = null;
  /** The picked text whose index the panel has not sent yet. */
  let pickedWaiting: string | null = null;
  /** What the open card shows. */
  let shown: CardContent | null = null;

  /** `what`: the index of one of the panel's paragraphs, or the text the reader picked. */
  function openCard(element: Element, what: number | string) {
    openElement?.removeAttribute(OPEN);
    openElement = element;
    openIndex = typeof what === 'number' ? what : null;
    pickedWaiting = typeof what === 'string' ? what : null;
    element.setAttribute(OPEN, '');
    cursorStart = null;
    label.textContent = 'ReadDial';
    closeButton.setAttribute('aria-label', uiText().card.close);
    render({ kind: 'waiting' });
    card.classList.toggle('dark', cardIsDark(theme));
    if (!host.isConnected) document.documentElement.append(host);
    place();
    makeRoom();
    send(typeof what === 'number' ? { type: 'open', index: what } : { type: 'pick', text: what });
  }

  /** The open text's own bottom margin, kept while the card makes room under it. */
  let room: { element: HTMLElement; value: string; priority: string } | null = null;

  /**
   * Moves the rest of the page down by the card's height, so the card covers
   * no text (before, the next paragraph showed beside a narrow card). A larger
   * bottom margin on the open text does it; an element without one (inline
   * text, a table cell) keeps the card over the page as before.
   */
  function makeRoom() {
    if (!(openElement instanceof HTMLElement) || !host.isConnected) return;
    if (room?.element !== openElement) {
      freeRoom();
      room = {
        element: openElement,
        value: openElement.style.getPropertyValue('margin-bottom'),
        priority: openElement.style.getPropertyPriority('margin-bottom'),
      };
    }
    openElement.style.setProperty('margin-bottom', `${card.offsetHeight + 20}px`, 'important');
  }

  /** Gives the open text its own margin back. */
  function freeRoom() {
    if (!room) return;
    const { element, value, priority } = room;
    if (value) element.style.setProperty('margin-bottom', value, priority);
    else element.style.removeProperty('margin-bottom');
    room = null;
  }

  // The card grows when its text or the help on a word arrives.
  new ResizeObserver(() => makeRoom()).observe(card);

  function closeCard() {
    if (openElement === null) return;
    shadeOriginal(undefined);
    freeRoom();
    openElement.removeAttribute(OPEN);
    openElement = null;
    openIndex = null;
    pickedWaiting = null;
    host.remove();
    send({ type: 'closed' });
  }

  /** Puts the card right under its paragraph, as wide as the paragraph. */
  function place() {
    if (!openElement) return;
    const rect = openElement.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 300), 640, document.documentElement.clientWidth - 16);
    const left = Math.min(Math.max(rect.left, 8), document.documentElement.clientWidth - width - 8);
    host.style.top = `${rect.bottom + window.scrollY + 10}px`;
    host.style.left = `${left + window.scrollX}px`;
    card.style.width = `${width}px`;
  }

  function render(content: CardContent) {
    // New content replaces the text; a reader moving through it by keyboard keeps the focus.
    const textHadFocus = shadow.activeElement instanceof HTMLElement && shadow.activeElement.classList.contains('text');
    shown = content;
    body.replaceChildren();
    shadeOriginal(content.kind === 'done' ? content.help?.original : undefined);
    const paragraph = (text: string, className: string) => {
      const element = document.createElement('p');
      element.className = className;
      element.textContent = text;
      return element;
    };
    switch (content.kind) {
      case 'waiting':
        body.append(paragraph(uiText().card.simplifying, 'muted'));
        break;
      case 'done': {
        const text = renderText(content.text, content.lang, content.help);
        body.append(text);
        if (content.help) renderHelp(content.help, content.text, content.lang);
        if (textHadFocus && content.help) text.focus();
        break;
      }
      case 'error': {
        body.append(paragraph(content.message, 'muted'));
        if (content.link) {
          const { url, label } = ERROR_LINKS[content.link];
          const link = document.createElement('a');
          link.className = 'credit-link';
          link.href = url;
          link.target = '_blank';
          link.rel = 'noreferrer';
          link.textContent = `${label(uiText())} ↗`;
          body.append(link);
        }
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'retry';
        retry.textContent = uiText().card.retry;
        retry.addEventListener('click', () => {
          if (openIndex !== null) send({ type: 'retry', index: openIndex });
          // The answer with its index never came: ask for the text again.
          else if (pickedWaiting !== null) send({ type: 'pick', text: pickedWaiting });
        });
        body.append(retry);
        break;
      }
      case 'not-simplified':
        body.append(paragraph(content.reason, 'muted'));
        break;
    }
  }

  /** The simplified text; with phrase help, every word can be clicked. */
  function renderText(text: string, lang: string, help: CardHelp | null): HTMLElement {
    const element = document.createElement('p');
    element.className = help ? 'text clickable' : 'text';
    element.lang = lang;
    if (!help) {
      element.textContent = text;
      return element;
    }
    const phraseOf = (start: number) =>
      help.phrases.findIndex((spans) => spans.some((span) => start >= span.start && start < span.end));
    // The clicked sentence goes into one shaded span, so its translation's sentence is clear.
    const range = help.sentenceRange;
    const sentence = document.createElement('span');
    sentence.className = 'sentence';
    const into = (start: number, end: number) => (range && start >= range.start && end <= range.end ? sentence : element);
    const addText = (start: number, end: number) => {
      if (end <= start) return;
      // Text around the sentence's edges is split so the shading starts and ends exactly there.
      const cuts = range ? [start, Math.min(Math.max(range.start, start), end), Math.min(Math.max(range.end, start), end), end] : [start, end];
      for (let i = 0; i < cuts.length - 1; i++) {
        const from = cuts[i] as number;
        const to = cuts[i + 1] as number;
        if (to > from) into(from, to).append(text.slice(from, to));
      }
    };
    let last = 0;
    for (const token of tokenize(text)) {
      addText(last, token.start);
      const word = document.createElement('span');
      word.textContent = token.word;
      word.dataset.start = String(token.start);
      const phrase = phraseOf(token.start);
      if (phrase >= 0) word.className = phrase === help.active ? 'phrase active' : 'phrase';
      into(token.start, token.end).append(word);
      // The paragraph is not on the page yet, so isConnected cannot tell: check the parent.
      if (range && token.start >= range.start && sentence.parentNode !== element) element.append(sentence);
      last = token.end;
    }
    addText(last, text.length);
    // Keyboard: Tab to the text, the arrow keys (Home, End) choose a word, Enter or Space explains it.
    element.tabIndex = 0;
    element.setAttribute('aria-label', uiText().card.textLabel);
    const words = () => [...element.querySelectorAll<HTMLElement>('[data-start]')];
    const showCursor = () => {
      const focused = shadow.activeElement === element;
      for (const word of words()) word.classList.toggle('cursor', focused && Number(word.dataset.start) === cursorStart);
    };
    element.addEventListener('focus', () => {
      if (cursorStart === null || !words().some((word) => Number(word.dataset.start) === cursorStart)) {
        cursorStart = Number(words()[0]?.dataset.start ?? 0);
      }
      showCursor();
    });
    element.addEventListener('blur', showCursor);
    element.addEventListener('keydown', (event) => {
      const list = words();
      const at = list.findIndex((word) => Number(word.dataset.start) === cursorStart);
      if ((event.key === 'Enter' || event.key === ' ') && at >= 0 && openIndex !== null) {
        send({ type: 'word', index: openIndex, offset: Number(list[at]?.dataset.start) });
      } else {
        const to =
          event.key === 'ArrowRight' ? Math.min(at + 1, list.length - 1)
          : event.key === 'ArrowLeft' ? Math.max(at - 1, 0)
          : event.key === 'Home' ? 0
          : event.key === 'End' ? list.length - 1
          : null;
        if (to === null) return;
        cursorStart = Number(list[to]?.dataset.start ?? cursorStart);
        showCursor();
      }
      // The page's own keyboard shortcuts must not act on these keys too.
      event.preventDefault();
      event.stopPropagation();
    });
    element.addEventListener('click', (event) => {
      if (String(window.getSelection() ?? '').trim() !== '') return;
      const start = (event.target as Element | null)?.closest?.('[data-start]')?.getAttribute('data-start');
      if (start !== null && start !== undefined && openIndex !== null) {
        cursorStart = Number(start);
        send({ type: 'word', index: openIndex, offset: Number(start) });
      }
    });
    return element;
  }

  /** The meaning of the clicked phrase, and the sentence's translation. */
  function renderHelp(help: CardHelp, text: string, lang: string) {
    const add = (text: string, className: string, lang?: string) => {
      const element = document.createElement('p');
      element.className = className;
      element.textContent = text;
      if (lang) element.lang = lang;
      return element;
    };
    const box = document.createElement('div');
    box.className = 'help';
    if (help.details) {
      const words = add(help.details.words, 'words');
      if (help.details.lemma && help.details.lemma.toLowerCase() !== help.details.words.toLowerCase()) {
        const lemma = document.createElement('span');
        lemma.className = 'lemma';
        lemma.textContent = ` · ${help.details.lemma}`;
        words.append(lemma);
      }
      box.append(words, add(help.details.meaning, 'meaning', help.helpLanguage));
      if (help.details.explanation) box.append(add(help.details.explanation, 'explanation', help.helpLanguage));
    } else if (help.looking) {
      box.append(add(uiText().phrase.looking, 'muted'));
    } else if (help.message) {
      box.append(add(help.message, 'muted'));
    }
    if (help.sentence) {
      if ('text' in help.sentence) {
        box.append(add(uiText().phrase.sentenceLabel, 'sentence-label'));
        box.append(add(help.sentence.text, 'translation', help.helpLanguage));
      } else {
        box.append(add(help.sentence.progress, 'sentence-label'));
      }
    }
    // The clicked sentence in Google Translate, opened only when the reader clicks the link.
    // A word clicked in the original paragraph: its sentence there.
    const source = help.original ? (openIndex === null ? undefined : originals.get(openIndex)) : text;
    const range = help.original ? help.original.sentenceRange : help.sentenceRange;
    if (source !== undefined && range && translatesTo(lang, help.helpLanguage)) {
      const sentence = source.slice(range.start, range.end).trim();
      if (sentence) {
        const link = document.createElement('a');
        link.className = 'translate-link';
        link.href = googleTranslateUrl(sentence, lang, help.helpLanguage);
        link.target = '_blank';
        link.rel = 'noreferrer';
        link.title = googleTranslateTitle(sentence);
        link.textContent = `${uiText().phrase.openSentence}\u00a0↗`;
        link.setAttribute('aria-label', `${uiText().phrase.openSentence}${uiText().google.newTab}`);
        const row = document.createElement('p');
        row.className = 'links';
        row.append(link);
        box.append(row);
      }
    }
    // A word clicked in the original paragraph above: said, so it is clear which word this is.
    if (help.original && box.childElementCount > 0) box.prepend(add(uiText().card.inOriginal, 'where'));
    if (box.childElementCount > 0) body.append(box);
    else body.append(add(uiText().card.tipWords, 'hint'));
  }

  // --- Words in the original paragraph ----------------------------------------

  /** The open paragraph's text on the page, from its text nodes, and where each node starts in it. */
  function pageText(element: Element): { text: string; nodes: { node: Text; start: number }[] } {
    const nodes: { node: Text; start: number }[] = [];
    let text = '';
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('script, style, noscript, template')) continue;
      nodes.push({ node: node as Text, start: text.length });
      text += (node as Text).data;
    }
    return { text, nodes };
  }

  /** A DOM range for a span of that text. */
  function domRange(nodes: { node: Text; start: number }[], span: Span): Range | null {
    const at = (offset: number, end: boolean) =>
      nodes.find(({ node, start }) => (end ? offset > start : offset >= start) && offset <= start + node.data.length);
    const from = at(span.start, false);
    const to = at(span.end, true);
    if (!from || !to) return null;
    const range = document.createRange();
    range.setStart(from.node, span.start - from.start);
    range.setEnd(to.node, span.end - to.start);
    return range;
  }

  /** The text position under the mouse. */
  function caretAt(x: number, y: number): { node: Node; offset: number } | null {
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const position = doc.caretPositionFromPoint?.(x, y);
    if (position) return { node: position.offsetNode, offset: position.offset };
    const range = doc.caretRangeFromPoint?.(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }

  /**
   * The word clicked in the open card's original paragraph, as a place in the
   * original text the panel knows; null when the click was not on a word, or
   * on one that text does not have (a hidden label, say).
   */
  function originalWordAt(event: MouseEvent): number | null {
    const known = openIndex === null ? undefined : originals.get(openIndex);
    if (!openElement || known === undefined) return null;
    const caret = caretAt(event.clientX, event.clientY);
    if (!caret || caret.node.nodeType !== Node.TEXT_NODE || !openElement.contains(caret.node)) return null;
    const { text, nodes } = pageText(openElement);
    const at = nodes.find(({ node }) => node === caret.node);
    if (!at) return null;
    const pairs = pairWords(text, known);
    const word = pageWordAt(pairs, at.start + caret.offset);
    const token = word === null ? undefined : pairs.page[word];
    if (word === null || !token) return null;
    // The caret is only the nearest place to the click: the click must be on the word itself.
    const rects = Array.from(domRange(nodes, token)?.getClientRects() ?? []);
    const { clientX: x, clientY: y } = event;
    if (!rects.some((rect) => x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1)) return null;
    return knownOffset(pairs, word);
  }

  /** Shades the clicked sentence and phrase in the open card's original paragraph, or clears the shading. */
  function shadeOriginal(original: CardHelp['original']) {
    const registry = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const HighlightClass = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!registry || !HighlightClass) return;
    registry.delete(SENTENCE_SHADE);
    registry.delete(PHRASE_SHADE);
    const known = openIndex === null ? undefined : originals.get(openIndex);
    if (!original || !openElement || known === undefined) return;
    const { text, nodes } = pageText(openElement);
    const pairs = pairWords(text, known);
    const ranges = (spans: Span[]) => spans.map((span) => domRange(nodes, span)).filter((range): range is Range => range !== null);
    const sentence = original.sentenceRange ? pageRange(pairs, original.sentenceRange) : null;
    if (sentence) registry.set(SENTENCE_SHADE, new HighlightClass(...ranges([sentence])));
    if (original.spans) registry.set(PHRASE_SHADE, new HighlightClass(...ranges(pageSpans(pairs, original.spans))));
  }

  // --- Page events ----------------------------------------------------------

  const onClick = (event: MouseEvent) => {
    // Only the reader's own clicks: a page must not be able to make ReadDial send requests.
    if (!event.isTrusted) return;
    if (event.button !== 0 || event.composedPath().includes(host)) return;
    if (retired) {
      closeCard();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    // A click on a link or a button inside the paragraph does what the page wants.
    if (target?.closest(INTERACTIVE)) return;
    const block = target?.closest(`[${MARK}]`) ?? null;
    const picked = block || !target ? null : pickAt(target);
    const element = block ?? picked;
    if (!element) {
      closeCard();
      return;
    }
    // Selecting text to copy it is not a click on the paragraph.
    if (String(window.getSelection() ?? '').trim() !== '') return;
    if (element !== openElement) {
      openCard(element, block ? Number(block.getAttribute(MARK)) : pickedText(element));
      return;
    }
    // The card is open: a word in its original paragraph is explained once the
    // card shows the simplified text; while it is still on its way such a
    // click does nothing. Elsewhere in the paragraph a click closes the card.
    const words = shown?.kind === 'done' ? shown.help !== null : shown?.kind === 'waiting';
    const offset = words && openIndex !== null ? originalWordAt(event) : null;
    if (offset === null) closeCard();
    else if (shown?.kind === 'done' && openIndex !== null) send({ type: 'word', index: openIndex, offset, original: true });
  };
  /** Shows which other text can be clicked, only for the text under the mouse. */
  const onOver = (event: MouseEvent) => {
    if (retired) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || event.composedPath().includes(host) || target.closest(`[${MARK}]`)) hover(null);
    else hover(pickAt(target));
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeCard();
  };
  const onResize = () => place();

  function handle(message: unknown) {
    if (!isPanelToPage(message)) return;
    switch (message.type) {
      case 'init':
        if (normalizeUrl(message.url) !== normalizeUrl(location.href)) {
          send({ type: 'stale' });
          return;
        }
        panelHelp = { ...(message.language ? { language: message.language } : {}) };
        send({ type: 'ready', found: activate(message.blocks) });
        break;
      case 'picked':
        // The reader may have opened or closed another card in the meantime.
        if (message.text !== pickedWaiting || !openElement) return;
        pickedWaiting = null;
        openIndex = message.index;
        // The panel knows the picked text by this index now; a word in it is sent as a place in it.
        if (!originals.has(message.index)) originals.set(message.index, message.text);
        break;
      case 'card':
        if (message.index !== openIndex) return;
        label.textContent = message.label;
        render(message.content);
        place();
        break;
      case 'off':
        if (background) {
          stopBackground();
          break;
        }
        panelHelp = null;
        cleanUp();
        port?.disconnect();
        port = null;
        break;
    }
  }

  /** Marks the panel's paragraphs and starts listening to the reader; returns how many were found. */
  function activate(blocks: { index: number; text: string }[]): number {
    const found = mark(blocks);
    document.addEventListener('click', onClick, true);
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return found;
  }

  function cleanUp() {
    closeCard();
    unmark();
    originals.clear();
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('mouseover', onOver, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
  }

  /** Another one of these scripts started: when this one was cut off by an update, it makes way. */
  const onReplaced = () => {
    if (!reachesReadDial()) instance.stop();
  };
  document.addEventListener(REPLACED, onReplaced);

  const instance: Instance = {
    stop() {
      panelHelp = null;
      document.removeEventListener(REPLACED, onReplaced);
      stopBackground();
      cleanUp();
      quietly(() => port?.disconnect());
      port = null;
      quietly(() => browser.runtime.onConnect.removeListener(onConnect));
      quietly(() => browser.runtime.onMessage.removeListener(onCommand));
      quietly(unwatchSettings);
    },
    startBackground(url) {
      if (normalizeUrl(url) !== normalizeUrl(location.href)) return false;
      // The panel's help, if any, makes way; the panel itself shows it is off.
      panelHelp = null;
      port?.disconnect();
      port = null;
      cleanUp();
      background = true;
      // No article was read: every text on the page can be picked.
      activate([]);
      return true;
    },
    markBackground(blocks) {
      if (!background) return 0;
      return mark(blocks);
    },
  };
  window.__readdialPageCards = instance;
});

/**
 * Whether the card is dark: as the reader chose with the colour button, or on
 * "auto" as the page is, since a dark card on a light news site looks wrong.
 */
function cardIsDark(theme: Theme): boolean {
  return theme === 'auto' ? pageIsDark() : theme === 'dark';
}

/** Whether the page has a dark background, so the card can match it. */
function pageIsDark(): boolean {
  for (const element of [document.body, document.documentElement]) {
    const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(element).backgroundColor);
    if (!match || match[4] === '0') continue; // transparent: look further up
    const [r, g, b] = [match[1], match[2], match[3]].map(Number) as [number, number, number];
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }
  return false; // no background at all: the browser's white
}

/** The same page, also when only the #fragment differs. */
function normalizeUrl(url: string): string {
  return url.split('#')[0] ?? url;
}
