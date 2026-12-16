// Texts the reader picked on the page: text the panel did not read as part of
// the article. They follow the same rules as the article (consent, budget, one
// request each) and are simplified only after a click.
// Pure module, unit-tested.

import { languageName, otherLanguage } from '../extract/language';
import { normalizeWhitespace, type Block } from '../extract/paragraphs';

/**
 * The index of a picked text, adding it to `picks` when it is new. Picks are
 * numbered after the article's blocks. A text that is a paragraph of the
 * article after all (the page shows it twice, or it was not found on the page)
 * keeps that paragraph's index, so it is not simplified twice.
 */
export function pickIndex(
  blocks: readonly Block[],
  /** The article's paragraphs that are simplified, as block indices. */
  indices: readonly number[],
  picks: string[],
  text: string,
): number {
  const picked = normalizeWhitespace(text);
  const inArticle = indices.find((index) => blocks[index]?.text === picked);
  if (inArticle !== undefined) return inArticle;
  const known = picks.indexOf(picked);
  if (known >= 0) return blocks.length + known;
  picks.push(picked);
  return blocks.length + picks.length - 1;
}

/**
 * Why a picked text is not simplified, or null when it may be. The limit on
 * paragraphs per page counts for picks too, separately from the article.
 */
export function pickRefusal(
  text: string,
  /** How many texts were picked on this page before this one. */
  before: number,
  options: { targetLanguage: string; maxPerPage: number; anyLanguage: boolean },
): string | null {
  const other = options.anyLanguage ? null : otherLanguage(text, options.targetLanguage);
  if (other) return `This text looks like ${languageName(other)}; ReadDial simplifies Dutch.`;
  if (before >= options.maxPerPage) {
    return `You picked ${options.maxPerPage} texts on this page, the most ReadDial simplifies. You can raise “Max paragraphs per page” in Settings.`;
  }
  return null;
}
