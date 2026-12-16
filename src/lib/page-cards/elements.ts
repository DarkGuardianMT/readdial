// The elements of a live page that can hold one of the panel's paragraphs.

import { MIN_PARAGRAPH_WORDS, countWords, normalizeWhitespace } from '../extract/paragraphs';

/** The same elements the panel reads (src/lib/extract/read-page.ts). */
export const BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, dd';

/** Elements that hold other blocks, so a div with one of these inside is a container, not a paragraph. */
const CONTAINER_SELECTOR = `${BLOCK_SELECTOR}, div, section, article, ul, ol, table, figure, form, header, footer, nav, aside, main`;

/**
 * Innermost block elements, plus divs that hold only text and inline elements:
 * some sites (RTV Utrecht, the lead on nu.nl and VRT) write paragraphs as
 * <div>, which Readability turns into paragraphs in its copy. In page order.
 */
export function textElements(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll(`${BLOCK_SELECTOR}, div`)).filter((element) =>
    element.tagName === 'DIV'
      ? element.querySelector(CONTAINER_SELECTOR) === null && (element.textContent ?? '').trim() !== ''
      : element.querySelector(BLOCK_SELECTOR) === null,
  );
}

/** Clicks on these are the page's own: links and form controls keep working. */
export const INTERACTIVE =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="tab"], [role="option"], [role="checkbox"], [role="switch"], [role^="menuitem"], [contenteditable]';

/** Text in menus is for finding the way on the site, not for reading. */
const MENU = 'nav, menu, [role="navigation"], [role="menu"], [role="menubar"], [role="tablist"], [role="toolbar"]';

/** Elements that can hold a text of their own, next to the blocks the panel reads. */
const PICK_SELECTOR = `${BLOCK_SELECTOR}, div, dt, td, th, figcaption, caption, address, section, article, aside, header, footer, main`;

/** Of a text that is mostly links (a list of other articles) the links are what the reader wants. */
const MAX_LINK_SHARE = 0.5;

/**
 * The text around `target` that the reader can pick to have simplified, for
 * text the panel did not read itself; null when a click there is the page's own
 * (links, buttons, menus, forms) or when there is no text of a few words.
 * Taken at the click, not up front: pages add text while the reader scrolls.
 */
export function pickableElement(target: Element): Element | null {
  if (target.closest(`${INTERACTIVE}, ${MENU}`)) return null;
  // Some sites wrap the whole page in one form; that one is not a form to fill in.
  const form = target.closest('form');
  if (form && form.querySelector('h1, article, main') === null) return null;

  const element = target.closest(PICK_SELECTOR);
  // Space between blocks: the element holds other blocks, not one text.
  if (!element || element.querySelector(CONTAINER_SELECTOR) !== null) return null;
  const text = pickedText(element);
  if (countWords(text) < MIN_PARAGRAPH_WORDS) return null;
  const linked = Array.from(element.querySelectorAll('a')).reduce((sum, link) => sum + normalizeWhitespace(link.textContent ?? '').length, 0);
  return linked > text.length * MAX_LINK_SHARE ? null : element;
}

/** The text of a picked element, without scripts, buttons and footnote markers. */
export function pickedText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const part of Array.from(copy.querySelectorAll('script, style, noscript, template, svg, button, select, textarea'))) part.remove();
  for (const br of Array.from(copy.querySelectorAll('br'))) br.replaceWith(' ');
  for (const sup of Array.from(copy.querySelectorAll('sup'))) {
    if (/^\s*\[[^\]]*\]\s*$/.test(sup.textContent ?? '')) sup.remove();
  }
  return normalizeWhitespace(copy.textContent ?? '');
}
