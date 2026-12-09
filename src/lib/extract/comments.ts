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
