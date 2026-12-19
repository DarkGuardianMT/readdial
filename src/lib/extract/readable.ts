// Finds the article in a copy of the page with Readability. Used by the
// script injected into the tab (src/entrypoints/extract-article.ts).
//
// Some sites split one article into many boxes, each nested a few levels deep,
// with an advert between them (BBC since 2026: eight boxes of seven or eight
// paragraphs). Readability then takes only one box: it joins neighbouring
// boxes only when they sit side by side under the same parent. When the
// result holds much less text than the page's own <article>, the copy is read
// again with those wrappers taken away, so the boxes become neighbours.

import { Readability } from '@mozilla/readability';
import { paragraphText, removeCommentSections, removeNotForReading } from './comments';

export type ReadableArticle = NonNullable<ReturnType<Readability<string>['parse']>>;

/** Below this share of the <article>'s paragraph text, the page is read again. */
export const MIN_SHARE = 0.6;

/** A copy of the page without comments and the other parts that are never read. */
function cleanCopy(page: Document, comments = true): { doc: Document; removed: number } {
  const doc = page.cloneNode(true) as Document;
  removeNotForReading(doc);
  return { doc, removed: comments ? removeCommentSections(doc) : 0 };
}

/** The page's <article> with the most paragraph text, if it has any. */
export function largestArticle(root: ParentNode): Element | null {
  let best: Element | null = null;
  let most = 0;
  for (const article of Array.from(root.querySelectorAll('article'))) {
    const length = paragraphText(article);
    if (length > most) {
      best = article;
      most = length;
    }
  }
  return best;
}

/**
 * Inside `region`: removes boxes without text or pictures (advert slots), then
 * every wrapper that holds just one box, so boxes that were far apart in the
 * tree become neighbours.
 */
export function flattenWrappers(region: Element): void {
  // Innermost first, so a box that held only empty boxes goes too.
  for (const element of Array.from(region.querySelectorAll('*')).reverse()) {
    if ((element.textContent ?? '').trim() === '' && element.querySelector('img, picture, video, svg, iframe') === null) {
      if (!['IMG', 'PICTURE', 'VIDEO', 'SVG', 'IFRAME', 'BR', 'HR'].includes(element.tagName.toUpperCase())) element.remove();
    }
  }
  for (const element of Array.from(region.querySelectorAll('div, section')).reverse()) {
    const child = element.children[0];
    const ownText = Array.from(element.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== '');
    if (element.children.length === 1 && child && !ownText) element.replaceWith(child);
  }
}

/** Characters of text, without spaces. */
const textLength = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, '').length;

/** The article on `page`, or null when Readability finds none. `page` itself is not changed. */
export function readArticle(page: Document): ReadableArticle | null {
  // Reader comments can outweigh the article; take them out of the copy first.
  // If that leaves nothing, try once more with the comments.
  const first = cleanCopy(page);
  let article = new Readability(first.doc).parse();
  if (!article?.content && first.removed > 0) article = new Readability(cleanCopy(page, false).doc).parse();
  if (!article?.content) return article;

  // Much of the page's own article is missing: read again with the boxes side by side.
  const region = largestArticle(page);
  if (!region || textLength(article.textContent) >= MIN_SHARE * paragraphText(region)) return article;
  const again = cleanCopy(page).doc;
  const copied = largestArticle(again);
  if (!copied) return article;
  flattenWrappers(copied);
  const retry = new Readability(again).parse();
  return retry?.content && textLength(retry.textContent) > textLength(article.textContent) ? retry : article;
}
