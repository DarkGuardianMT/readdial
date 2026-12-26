// When the panel reads a page by itself: after a click on the toolbar button,
// and when the reader goes to another article in the tab they are reading.
// Pure module, unit-tested.

import type { Article } from './types';

/**
 * Above this share of link text a page is a list of articles, not an article.
 * Measured on 2026-12-16: articles on five Dutch news sites had at most 5% of
 * their text in links, home and section pages 90% or more.
 */
const LIST_LINK_SHARE = 0.5;

/** A home or section page: nearly all of what Readability found there is links. */
export function isListPage(root: Pick<ParentNode, 'querySelectorAll'> & { textContent: string | null }): boolean {
  const length = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, '').length;
  const total = length(root.textContent);
  if (total === 0) return false;
  let linked = 0;
  for (const link of Array.from(root.querySelectorAll('a'))) linked += length(link.textContent);
  return linked / total > LIST_LINK_SHARE;
}

/** The same page, also when only the #fragment differs. */
export function samePage(a: string, b: string): boolean {
  return a.split('#')[0] === b.split('#')[0];
}

/** What to do when a page finished loading in the tab the reader looks at. */
export type AfterLoad =
  /** Read it: another page in the tab of the article, or nothing was shown yet. */
  | 'read'
  /** The article itself was reloaded: only the help on the page has to come back. */
  | 'restart-cards'
  /** Another page, which Chrome does not let ReadDial read before the reader clicks the toolbar button. */
  | 'no-access'
  | 'nothing';

export function afterLoad(
  shown: Pick<Article, 'source' | 'tabId' | 'url'> | null,
  /** `url` is only known when Chrome lets ReadDial read this tab. */
  tab: { id?: number; url?: string },
): AfterLoad {
  if (tab.id === undefined) return 'nothing';
  if (!shown) return tab.url ? 'read' : 'no-access';
  // Pasted text, or an article from another tab: the reader is still busy with that.
  if (shown.source !== 'page' || shown.tabId !== tab.id) return 'nothing';
  if (!tab.url) return 'no-access';
  return shown.url && samePage(shown.url, tab.url) ? 'restart-cards' : 'read';
}

/** How many articles are remembered while the panel is open. */
const REMEMBERED = 10;

/**
 * The same article as one read before (the reader went back to it), or
 * `article` itself. What was simplified is kept per article object, so this
 * saves simplifying, and in cloud mode paying for, the same text twice.
 * `recent` is updated: newest first.
 */
export function rememberArticle(recent: Article[], article: Article): Article {
  const same = recent.findIndex(
    (known) =>
      known.tabId === article.tabId &&
      known.url !== null &&
      article.url !== null &&
      samePage(known.url, article.url) &&
      JSON.stringify(known.blocks) === JSON.stringify(article.blocks),
  );
  const [known = article] = same >= 0 ? recent.splice(same, 1) : [];
  recent.unshift(known);
  recent.length = Math.min(recent.length, REMEMBERED);
  return known;
}
