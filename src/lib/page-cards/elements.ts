// The elements of a live page that can hold one of the panel's paragraphs.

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
