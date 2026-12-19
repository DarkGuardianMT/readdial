// Turning raw text into a clean list of blocks (headings and paragraphs).
// Pure module: used by the side panel for both extracted pages and pasted text.

import { isBoilerplate, isListLine, startsSiteList } from './boilerplate';

export type BlockKind = 'heading' | 'paragraph';

export interface Block {
  kind: BlockKind;
  text: string;
}

/** A block as read from the page: list items are marked, for cleanBlocks only. */
export interface PageBlock extends Block {
  listItem?: boolean;
}

/**
 * Paragraphs with fewer words than this are usually captions, bylines or
 * buttons; the ones that are a sentence (see isShortSentence) are kept but
 * not simplified: there is nothing to make simpler.
 */
export const MIN_PARAGRAPH_WORDS = 4;

/** Collapse runs of whitespace (including non-breaking spaces) into single spaces. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/[\s ]+/g, ' ').trim();
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

/**
 * A short paragraph that is a sentence of its own ("U hoeft niet."), not a
 * caption, a byline or a button: two words or more, from a capital letter to
 * a full stop, question mark or exclamation mark ("Literatuur (o.a.)" is not one).
 */
export function isShortSentence(text: string): boolean {
  return countWords(text) >= 2 && /^["“‘'(]?[\p{Lu}\p{N}]/u.test(text) && /[.!?]["”’']?$/.test(text);
}

/** A paragraph long enough to simplify; shorter ones are shown as they are. */
export function isSimplifiable(block: { kind: string; text: string }): boolean {
  return block.kind === 'paragraph' && countWords(block.text) >= MIN_PARAGRAPH_WORDS;
}

/**
 * Clean blocks: normalize whitespace, drop empty and very short paragraphs
 * (but keep short sentences),
 * drop exact repeats (sites often repeat a lead paragraph), drop the site's
 * own lines (dates, calls to action, lists of other articles; see
 * boilerplate.ts), and drop a heading that has no paragraph after it.
 * For pages only: pasted text keeps everything the reader chose.
 */
export function cleanBlocks(blocks: PageBlock[]): Block[] {
  const seen = new Set<string>();
  const cleaned: Block[] = [];
  // Inside a list like "Kijk ook": its titles are skipped until a real paragraph comes.
  let inSiteList = false;

  for (const block of blocks) {
    const text = normalizeWhitespace(block.text);
    if (text === '') continue;
    if (startsSiteList(text)) {
      inSiteList = true;
      continue;
    }
    if (inSiteList) {
      // A heading ends the list: the article may go on after a "Lees ook" box.
      if (block.kind === 'paragraph' && isListLine(text)) continue;
      inSiteList = false;
    }
    if (block.kind === 'paragraph' && isBoilerplate(text)) continue;
    // Short list items ("a dry cough", "out of work") belong to the list around them.
    const keptShort = isShortSentence(text) || (block.listItem === true && countWords(text) >= 2);
    if (block.kind === 'paragraph' && countWords(text) < MIN_PARAGRAPH_WORDS && !keptShort) continue;

    const key = `${block.kind}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);

    // Two headings in a row: the first one has no content, so replace it.
    const previous = cleaned.at(-1);
    if (block.kind === 'heading' && previous?.kind === 'heading') cleaned.pop();

    cleaned.push({ kind: block.kind, text });
  }

  if (cleaned.at(-1)?.kind === 'heading') cleaned.pop();
  return cleaned;
}

/**
 * Split pasted text into paragraphs. Blank lines separate paragraphs; if the
 * text has no blank lines, every line break starts a new paragraph.
 * Pasted text keeps short paragraphs, because the user chose this text.
 */
export function splitPastedText(text: string): Block[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (normalized === '') return [];

  const parts = /\n[ \t]*\n/.test(normalized) ? normalized.split(/\n[ \t]*\n+/) : normalized.split('\n');

  return parts
    .map((part) => normalizeWhitespace(part))
    .filter((part) => part !== '')
    .map((part) => ({ kind: 'paragraph' as const, text: part }));
}

export function countParagraphs(blocks: Block[]): number {
  return blocks.filter((block) => block.kind === 'paragraph').length;
}
