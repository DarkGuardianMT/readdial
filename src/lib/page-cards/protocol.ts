// Messages between the side panel and the script that shows cards on the
// page (src/entrypoints/page-cards.ts). The panel opens the connection with
// tabs.connect, so only the one tab that was read takes part.

import { isPageLanguage, type PageLanguage } from '../settings/schema';
import type { ErrorLink } from '../providers/errors';

export const PAGE_CARDS_PORT = 'readdial-page-cards';

// Without the side panel ("Simplify this page" in the small window), the page
// script talks to the background script instead. Chrome ends an idle
// background script after 30 seconds, and with it every connection, so here
// the page opens the connection itself, again after each break, when the
// reader clicks a text.
export const PAGE_CARDS_BACKGROUND_PORT = 'readdial-page-cards-background';

/**
 * Sent to the page script (tabs.sendMessage) to turn the help off without the
 * panel. It is turned on with a direct call instead (startPageCards), which
 * also tells whether it worked.
 */
export type BackgroundCardsCommand = { type: 'readdial/cards-stop' };

/** From the small window to the background script: it opened, with a local model to load. */
export const LOCAL_WARM = 'readdial/local-warm';

/** From the small window: "Simplify this page" was clicked, and the local model is to work through the article. */
export const LOCAL_READ = 'readdial/local-read';

export interface LocalReadMessage {
  type: typeof LOCAL_READ;
  tabId: number;
}

export function isLocalReadMessage(value: unknown): value is LocalReadMessage {
  return hasType(value) && value.type === LOCAL_READ && typeof (value as { tabId?: unknown }).tabId === 'number';
}

export function isBackgroundCardsCommand(value: unknown): value is BackgroundCardsCommand {
  return hasType(value) && value.type === 'readdial/cards-stop';
}

/** Phrase help for the simplified text in the card; worked out by the panel. */
export interface CardHelp {
  helpLanguage: string;
  /** The underlined phrases: the character ranges of each one's words. */
  phrases: { start: number; end: number }[][];
  /** The phrase the reader clicked, as an index into `phrases`. */
  active: number | null;
  details?: { words: string; lemma?: string; meaning: string; explanation?: string };
  /** A lookup is on its way. */
  looking: boolean;
  /** Nothing found for the clicked word, or the lookup failed. */
  message?: string;
  /** The clicked sentence in the help language (Chrome's translation, next to a local model). */
  sentence?: { text: string } | { progress: string };
  /** Where the clicked sentence is in the text, to shade it. */
  sentenceRange?: { start: number; end: number };
  /**
   * The reader clicked a word in the original paragraph on the page, not in
   * the card: `details`, `message` and `sentence` are about that word, and
   * these places are in the original text (the one the page was given), to
   * shade them on the page. `phrases` stay the card's own underlines.
   */
  original?: { spans: { start: number; end: number }[] | null; sentenceRange?: { start: number; end: number } };
}

/** What the card shows for one paragraph. */
export type CardContent =
  | { kind: 'waiting' }
  | { kind: 'done'; text: string; lang: string; help: CardHelp | null }
  /** link: where the reader can do something about it. */
  | { kind: 'error'; message: string; link?: ErrorLink }
  /** Not simplified, and why (setup, consent, page limit). */
  | { kind: 'not-simplified'; reason: string };

export type PanelToPage =
  /** `language`: the page's, so the cards can go on in it once the panel closes. */
  | { type: 'init'; url: string; blocks: { index: number; text: string }[]; language?: PageLanguage }
  | { type: 'card'; index: number; label: string; content: CardContent }
  /** The index the panel gave to a text the reader picked; its card follows. */
  | { type: 'picked'; text: string; index: number }
  | { type: 'off' };

export type PageToPanel =
  | { type: 'ready'; found: number }
  /** The tab shows another page than the one that was read. */
  | { type: 'stale' }
  | { type: 'open'; index: number }
  /** The reader clicked a text that is not one of the panel's paragraphs. */
  | { type: 'pick'; text: string }
  | { type: 'retry'; index: number }
  /**
   * The reader clicked the word that starts at `offset` in the card's text,
   * or with `original` in the original text of the open card's paragraph (the
   * text the page was given for that index).
   */
  | { type: 'word'; index: number; offset: number; original?: boolean }
  /**
   * The furthest of the article's paragraphs that was on screen on the page,
   * so the local model keeps a few paragraphs ahead of the reader.
   */
  | { type: 'reached'; index: number }
  | { type: 'closed' }
  /**
   * To the background script: the side panel closed (it disconnected without
   * turning the help off first), so the cards go on without it, as the small
   * window's, in the page's `language` when the panel told it.
   */
  | { type: 'keep'; language?: PageLanguage };

function hasType(value: unknown): value is { type: unknown } {
  return typeof value === 'object' && value !== null && 'type' in value;
}

export function isPageToPanel(value: unknown): value is PageToPanel {
  if (!hasType(value)) return false;
  switch (value.type) {
    case 'ready':
      return typeof (value as { found?: unknown }).found === 'number';
    case 'open':
    case 'retry':
    case 'reached':
      return Number.isInteger((value as { index?: unknown }).index);
    case 'pick': {
      const text = (value as { text?: unknown }).text;
      return typeof text === 'string' && text.trim() !== '';
    }
    case 'word': {
      const original = (value as { original?: unknown }).original;
      return (
        Number.isInteger((value as { index?: unknown }).index) &&
        Number.isInteger((value as { offset?: unknown }).offset) &&
        (original === undefined || typeof original === 'boolean')
      );
    }
    case 'stale':
    case 'closed':
      return true;
    case 'keep': {
      const language = (value as { language?: unknown }).language;
      return language === undefined || isPageLanguage(language);
    }
    default:
      return false;
  }
}

export function isPanelToPage(value: unknown): value is PanelToPage {
  if (!hasType(value)) return false;
  switch (value.type) {
    case 'init':
      return typeof (value as { url?: unknown }).url === 'string' && Array.isArray((value as { blocks?: unknown }).blocks);
    case 'card':
      return Number.isInteger((value as { index?: unknown }).index);
    case 'picked':
      return (
        Number.isInteger((value as { index?: unknown }).index) && typeof (value as { text?: unknown }).text === 'string'
      );
    case 'off':
      return true;
    default:
      return false;
  }
}
