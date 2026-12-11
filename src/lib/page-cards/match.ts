// Finds, on the live page, the elements that hold the paragraphs the panel
// read. The panel's paragraphs come from Readability's copy of the page, so
// their text can differ slightly (removed share buttons, footnote markers).
// Pure module: works on texts, so it is unit-tested without a DOM.

import { normalizeWhitespace } from '../extract/paragraphs';

/** Characters compared when the texts are not exactly equal. */
const PREFIX_LENGTH = 60;

/** Footnote markers like "[1]" or "[noot 2]", which the panel's copy leaves out. */
function withoutFootnotes(text: string): string {
  return text.replace(/\[[^\]]{1,12}\]/g, '');
}

function key(text: string): string {
  return normalizeWhitespace(withoutFootnotes(text)).toLowerCase();
}

/**
 * For each candidate text on the page (in page order), the index of the
 * paragraph it holds, or -1. A paragraph is matched to one element at most:
 * an exact match first, otherwise an element that starts the same way.
 */
export function matchBlocks(blocks: readonly { index: number; text: string }[], candidates: readonly string[]): number[] {
  const result = candidates.map(() => -1);
  const used = new Set<number>();
  const candidateKeys = candidates.map(key);

  // Exact matches.
  const byKey = new Map<string, number[]>();
  candidateKeys.forEach((candidate, position) => {
    const list = byKey.get(candidate) ?? [];
    list.push(position);
    byKey.set(candidate, list);
  });
  const unmatched: { index: number; key: string }[] = [];
  for (const block of blocks) {
    const blockKey = key(block.text);
    const position = byKey.get(blockKey)?.find((p) => result[p] === -1);
    if (position === undefined) unmatched.push({ index: block.index, key: blockKey });
    else {
      result[position] = block.index;
      used.add(block.index);
    }
  }

  // Same beginning, for paragraphs whose text changed a little in the copy.
  for (const block of unmatched) {
    if (used.has(block.index) || block.key.length < 20) continue;
    const prefix = block.key.slice(0, PREFIX_LENGTH);
    const position = candidateKeys.findIndex((candidate, p) => result[p] === -1 && candidate.startsWith(prefix));
    if (position >= 0) {
      result[position] = block.index;
      used.add(block.index);
    }
  }
  return result;
}
