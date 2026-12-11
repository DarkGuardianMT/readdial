import { useCallback, useEffect, useRef, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { classifyScriptError } from '@/lib/extract/read-page';
import type { Article } from '@/lib/extract/types';
import { PAGE_CARDS_PORT, isPageToPanel, type CardContent, type PanelToPage } from '@/lib/page-cards/protocol';
import type { Settings } from '@/lib/settings/schema';
import { changedNumbers } from '@/lib/simplify/numbers';
import type { Simplification } from './useSimplification';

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
 * Experiment: shows a paragraph's simplified text in a card on the page itself.
 * The panel keeps doing the work (model, consent, budget); the script in the
 * page (src/entrypoints/page-cards.ts) only shows what this hook sends it.
 *
 * @param blockedReason Why nothing is simplified right now, or null.
 */
export function usePageCards(
  article: Article | null,
  simplification: Simplification,
  settings: Settings,
  blockedReason: string | null,
): PageCards {
  const [status, setStatus] = useState<PageCardsStatus>({ kind: 'off' });
  const portRef = useRef<Browser.runtime.Port | null>(null);
  const openRef = useRef<number | null>(null);
  const lastSentRef = useRef('');
  const latest = useRef({ article, simplification, settings, blockedReason });
  latest.current = { article, simplification, settings, blockedReason };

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
    const original = now.article.blocks[index]?.text ?? '';
    const message: PanelToPage = {
      type: 'card',
      index,
      label: cardLabel(now.settings, now.simplification),
      content: cardContent(index, original, now.simplification, now.settings, now.blockedReason),
    };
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
        .filter((block) => block.kind === 'paragraph')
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
            lastSentRef.current = '';
            now.focus(message.index);
            push();
            break;
          case 'retry':
            now.retry(message.index);
            break;
          case 'closed':
            openRef.current = null;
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
  original: string,
  simplification: Pick<Simplification, 'states' | 'indices' | 'provider'>,
  settings: Pick<Settings, 'targetLanguage' | 'limits'>,
  blockedReason: string | null,
): CardContent {
  if (!simplification.provider) {
    return { kind: 'not-simplified', reason: blockedReason ?? 'Nothing is simplified right now.' };
  }
  if (!simplification.indices.includes(index)) {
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
        changedNumbers: changedNumbers(original, state.text),
      };
    case 'error':
      return { kind: 'error', message: state.message };
    default:
      return { kind: 'waiting' };
  }
}
