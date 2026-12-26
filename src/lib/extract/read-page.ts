// Reads the article from a tab by injecting extract-article.js.
// Access comes from the activeTab permission: Chrome grants it for a tab when
// the user clicks the ReadDial toolbar button, so ReadDial never needs
// permanent access to all websites.

import { browser, type Browser } from 'wxt/browser';
import { isListPage } from './auto-read';
import { cleanBlocks, countParagraphs, type Block, type PageBlock } from './paragraphs';
import type { Article, PageExtractResult, ReadPageError, ReadPageResult } from './types';

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'chrome-search://',
  'chrome-untrusted://',
  'devtools://',
  'edge://',
  'about:',
  'view-source:',
  'https://chromewebstore.google.com/',
  'https://chrome.google.com/webstore',
];

/** Pages where Chrome never lets extensions run scripts. */
export function isRestrictedUrl(url: string): boolean {
  return RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

/** Map Chrome's executeScript error messages to something we can explain. */
export function classifyScriptError(message: string): ReadPageError {
  if (/chrome:\/\/|extensions gallery|cannot be scripted|chrome-extension:\/\//i.test(message)) {
    return 'restricted';
  }
  if (/cannot access|permission|host/i.test(message)) return 'no-access';
  return 'failed';
}

const BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, dd';

/** Text inside these is not part of the running article (captions, tables, asides). */
const SKIP_INSIDE = 'figure, figcaption, table, aside, nav';

/**
 * A block in an item of a list of text ("Symptoms include:" and two or more
 * items without pictures), where short items belong to the sentence before
 * them. Not an author box (NOS: one item with a photo) or a row of cards.
 * GOV.UK puts a <p> inside each <li>.
 */
function isTextListItem(element: Element): boolean {
  const item = element.closest('li');
  if (!item || item.querySelector('img, picture, svg, video') !== null) return false;
  const siblings = Array.from(item.parentElement?.children ?? []).filter((child) => child.tagName === 'LI');
  return siblings.length >= 2;
}

/**
 * Turn Readability's HTML into blocks. DOMParser builds an inert document:
 * scripts in it never run, and it is never inserted into the side panel.
 * Only the innermost blocks are kept (a <p> inside an <li> is taken once).
 */
export function htmlToBlocks(html: string): PageBlock[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Footnote markers like "[1]" (Wikipedia) are noise for a reader.
  // Other superscripts, such as the 2 in km², are kept.
  for (const sup of Array.from(doc.querySelectorAll('sup'))) {
    if (/^\s*\[[^\]]*\]\s*$/.test(sup.textContent ?? '')) sup.remove();
  }

  const elements = Array.from(doc.body.querySelectorAll(BLOCK_SELECTOR));

  return elements
    .filter((element) => element.querySelector(BLOCK_SELECTOR) === null)
    .filter((element) => element.closest(SKIP_INSIDE) === null)
    .map((element) => ({
      kind: /^H[1-6]$/.test(element.tagName) ? ('heading' as const) : ('paragraph' as const),
      text: element.textContent ?? '',
      ...(isTextListItem(element) ? { listItem: true } : {}),
    }));
}

/**
 * Tables in Readability's HTML with at least two rows of text. Their text is
 * not shown in the panel (see SKIP_INSIDE), so the panel says that they exist.
 */
export function countTables(html: string): number {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.body.querySelectorAll('table')).filter(
    (table) =>
      table.parentElement?.closest('table') == null &&
      Array.from(table.querySelectorAll('tr')).filter((row) => (row.textContent ?? '').trim() !== '').length >= 2,
  ).length;
}

/** The tab with this id, or without one the tab in front in this window. */
export async function findTab(tabId: number | undefined): Promise<Browser.tabs.Tab | undefined> {
  if (tabId !== undefined) return browser.tabs.get(tabId).catch(() => undefined);
  return (await browser.tabs.query({ active: true, currentWindow: true }))[0];
}

/** Reads the page in the panel's own tab (see findTab). */
export async function readPage(tabId?: number): Promise<ReadPageResult> {
  const tab = await findTab(tabId);
  if (tab?.id === undefined) return { ok: false, error: 'failed', detail: 'No tab.' };

  // tab.url is only visible when we have access to the tab (activeTab).
  if (tab.url && isRestrictedUrl(tab.url)) return { ok: false, error: 'restricted' };

  let result: PageExtractResult | undefined;
  try {
    const [injection] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['/extract-article.js'],
    });
    result = injection?.result as PageExtractResult | undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: classifyScriptError(message), detail: message };
  }

  if (!result) return { ok: false, error: 'failed', detail: 'The page returned nothing.' };
  if (!result.ok) {
    if (result.reason === 'error') return { ok: false, error: 'failed', detail: result.message };
    return { ok: false, error: 'no-article', page: toArticle({ ...result, siteName: null }, [], tab.id, tab.title) };
  }

  const blocks = cleanBlocks(htmlToBlocks(result.html));
  if (countParagraphs(blocks) === 0) {
    return { ok: false, error: 'no-article', page: toArticle(result, [], tab.id, tab.title) };
  }
  const list = isListPage(new DOMParser().parseFromString(result.html, 'text/html').body);
  const tables = countTables(result.html);
  const article = toArticle(result, blocks, tab.id, tab.title);
  return { ok: true, article: tables > 0 ? { ...article, tables } : article, list };
}

function toArticle(
  page: { title: string; url: string; siteName: string | null; lang: string },
  blocks: Block[],
  tabId: number,
  tabTitle: string | undefined,
): Article {
  return {
    source: 'page',
    title: page.title.trim() || tabTitle || 'Untitled page',
    // The page's own address: it belongs to the text that was read.
    url: typeof page.url === 'string' && page.url !== '' ? page.url : null,
    siteName: page.siteName,
    lang: page.lang,
    blocks,
    tabId,
  };
}
