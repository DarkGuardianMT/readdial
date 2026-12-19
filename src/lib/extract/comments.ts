// Removes reader comment sections from a copy of the page before Readability
// looks for the article.
//
// Readability lowers the score of elements named like "comment" or "replies",
// but only knows English names. A long comment section with Dutch names
// (Tweakers: <twk id="reactieContainer">, class "reactie") then has more text
// than the article and is picked instead of it.

/**
 * Words that sites use in the id or class of comment sections. "commentaar"
 * and "commentary" are left out on purpose: they can name an opinion article.
 */
const COMMENT_NAME = /comment(?!aar|ary)|reactie|reageer|reageren|discussie|disqus|replies|reacciones|yorum/i;

/** Never removed, even with a matching name: they hold the whole page. */
const KEEP_TAGS = new Set(['HTML', 'BODY', 'MAIN', 'ARTICLE']);

/** An element that holds the article itself is a page wrapper, not a comment section. */
const ARTICLE_MARKERS = 'h1, article, main, [itemprop="articleBody"]';

function nameOf(element: Element): string {
  const className = typeof element.className === 'string' ? element.className : (element.getAttribute('class') ?? '');
  return `${element.id} ${className}`;
}

export function isCommentSection(element: Element): boolean {
  if (KEEP_TAGS.has(element.tagName.toUpperCase())) return false;
  if (!COMMENT_NAME.test(nameOf(element))) return false;
  return element.querySelector(ARTICLE_MARKERS) === null;
}

/**
 * Removes comment sections from `root` (a copy of the page) and returns how
 * many were removed. Only the outermost match is counted.
 */
export function removeCommentSections(root: ParentNode): number {
  const matches = Array.from(root.querySelectorAll('[id], [class]')).filter(isCommentSection);
  let removed = 0;
  for (const element of matches) {
    // Skip elements inside a section that was already removed.
    if (!element.isConnected) continue;
    element.remove();
    removed++;
  }
  return removed;
}

/**
 * Sections that DPG Media sites (AD, Volkskrant, Trouw, Parool, HLN, nu.nl)
 * mark as not being article text. They sit inside the article, so Readability
 * keeps them: lists of videos and podcasts, the author box, the date line, the
 * subscription form on paid articles, polls. Text sections (PARAGRAPH, INTRO,
 * SUBHEADER, QUOTE and any type not listed) stay.
 */
const DPG_NOT_ARTICLE = [
  'AUTHOR', 'TIMESTAMP', 'LABEL', 'PREMIUM_INDICATOR', 'COMMENT_COUNT', 'COMMENTS', 'SHARE',
  'ADVERTISEMENT', 'MARKETING', 'GROUP', 'CROSS_PROMOTION', 'X_PACK', 'POLL', 'FREE_HTML',
  'VIDEO', 'VIDEO_NEWS', 'PODCAST_EPISODE', 'PODCAST_PLAYLIST',
].map((type) => `[data-content-type="${type}"]`);

/**
 * Parts of a page that are never text to read but that change what Readability
 * keeps: Wikipedia's "bewerken" links next to every heading (with them,
 * Readability drops all section headings), lists of references, footnotes and books ("refbegin", "appendix"),
 * audio and video players (their playlists read as paragraphs), the DPG
 * sections above, and boxes that sites add with scripts: "this content needs
 * cookies" placeholders, dialogs and newsletter sign-ups (RTV Utrecht) and
 * subscription offers (Piano, used by AD). Also image captions and credits
 * that are not in a <figure> (NPR) and bylines (BBC): the panel does not read
 * captions in a <figure> either. Removed from the copy of the page only.
 */
const NOT_FOR_READING = [
  '.mw-editsection',
  'ol.references',
  '.reflist',
  '.refbegin',
  '.appendix',
  '.mw-references-wrap',
  '[role="doc-endnotes"]',
  '.footnotes',
  '[aria-label*="speler" i]',
  '[aria-label*="player" i]',
  '[class*="consent" i]',
  'dialog',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[class*="dialog" i]',
  '[class*="modal" i]',
  '[class*="newsletter" i]',
  '[class*="nieuwsbrief" i]',
  '[class*="caption" i]',
  '[aria-label="Image credit" i]',
  '[class*="byline" i]',
  '[data-testid="byline" i]',
  '.piano-element',
  '[data-piano-template-root]',
  '[data-user-access-category="paywall"]',
  ...DPG_NOT_ARTICLE,
].join(', ');

/** Characters of paragraph text inside `root`: scripts and menus do not count. */
export function paragraphText(root: ParentNode): number {
  let length = 0;
  for (const paragraph of Array.from(root.querySelectorAll('p'))) {
    length += (paragraph.textContent ?? '').replace(/\s+/g, '').length;
  }
  return length;
}

/**
 * Removes the parts above from `root` (a copy of the page); returns how many.
 * Some selectors match on a word in a class name, so an element that holds
 * most of the page's paragraph text is kept: nu.nl puts the whole page in a
 * "modal-layer__page-behind".
 */
export function removeNotForReading(root: ParentNode): number {
  const total = paragraphText(root);
  let removed = 0;
  for (const element of Array.from(root.querySelectorAll(NOT_FOR_READING))) {
    if (!element.isConnected || element.tagName === 'BODY' || element.tagName === 'HTML') continue;
    if (total > 0 && paragraphText(element) > total / 2) continue;
    element.remove();
    removed++;
  }
  return removed;
}
