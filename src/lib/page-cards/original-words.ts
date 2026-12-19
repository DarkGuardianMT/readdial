// Words in the original paragraph on the page. While a card is open, the
// reader can click a word in the paragraph above it for its meaning there. The
// page's text and the text the panel read (Readability's copy) can differ a
// little: hidden labels, footnote markers, a word split by a tag. So the two
// are paired word by word (the longest common sequence of words), and a click
// on the page is turned into a place in the panel's text, and a phrase in the
// panel's text back into places on the page, only through words both share.
// Pure module, unit-tested.

import { tokenize, type Span, type Token } from '../phrases/locate';

/** Paragraphs are short; past this many word pairs (a whole page in one element) nothing is paired. */
const MAX_PAIRS = 400_000;

function same(a: Token, b: Token): boolean {
  return a.word.toLowerCase().replace(/’/g, "'") === b.word.toLowerCase().replace(/’/g, "'");
}

/** The words of the page's text and the panel's text, and which of them are the same word. */
export interface WordPairs {
  page: Token[];
  known: Token[];
  /** For each word of the panel's text, the index of the same word on the page, or -1. */
  pageOf: number[];
}

export function pairWords(pageText: string, knownText: string): WordPairs {
  const page = tokenize(pageText);
  const known = tokenize(knownText);
  const pageOf = known.map(() => -1);
  if (page.length * known.length > MAX_PAIRS) return { page, known, pageOf };
  // Longest common subsequence of the two word lists.
  const columns = page.length + 1;
  const lengths = new Uint16Array((known.length + 1) * columns);
  for (let i = known.length - 1; i >= 0; i--) {
    for (let j = page.length - 1; j >= 0; j--) {
      lengths[i * columns + j] = same(known[i] as Token, page[j] as Token)
        ? (lengths[(i + 1) * columns + j + 1] as number) + 1
        : Math.max(lengths[(i + 1) * columns + j] as number, lengths[i * columns + j + 1] as number);
    }
  }
  let i = 0;
  let j = 0;
  while (i < known.length && j < page.length) {
    if (same(known[i] as Token, page[j] as Token)) {
      pageOf[i] = j;
      i++;
      j++;
    } else if ((lengths[(i + 1) * columns + j] as number) >= (lengths[i * columns + j + 1] as number)) i++;
    else j++;
  }
  return { page, known, pageOf };
}

/** The word of the page's text at `offset` (a click), or null between words. */
export function pageWordAt(pairs: WordPairs, offset: number): number | null {
  const index = pairs.page.findIndex((token) => offset >= token.start && offset <= token.end);
  return index < 0 ? null : index;
}

/** Where a word of the page starts in the panel's text, or null when the panel's text does not have it. */
export function knownOffset(pairs: WordPairs, pageWord: number): number | null {
  const index = pairs.pageOf.indexOf(pageWord);
  return index < 0 ? null : (pairs.known[index] as Token).start;
}

/**
 * The places on the page of a part of the panel's text: one span per run of
 * words that follow each other on the page, so a phrase in two parts
 * ("neemt … af") stays in two parts. Words the page does not have are left out.
 */
export function pageSpans(pairs: WordPairs, spans: readonly Span[]): Span[] {
  const result: Span[] = [];
  for (const span of spans) {
    let run: { first: number; last: number } | null = null;
    const close = () => {
      if (!run) return;
      result.push({ start: (pairs.page[run.first] as Token).start, end: (pairs.page[run.last] as Token).end });
      run = null;
    };
    pairs.known.forEach((token, index) => {
      if (token.start < span.start || token.end > span.end) return;
      const at = pairs.pageOf[index] as number;
      if (at < 0) return;
      if (run && at === run.last + 1) run.last = at;
      else {
        close();
        run = { first: at, last: at };
      }
    });
    close();
  }
  return result;
}

/** A whole sentence of the panel's text on the page: from its first word the page has to its last. */
export function pageRange(pairs: WordPairs, range: Span): Span | null {
  const inside = pairs.known
    .map((token, index) => ({ token, at: pairs.pageOf[index] as number }))
    .filter(({ token, at }) => at >= 0 && token.start >= range.start && token.end <= range.end);
  const first = inside[0];
  const last = inside[inside.length - 1];
  if (!first || !last) return null;
  return { start: (pairs.page[first.at] as Token).start, end: (pairs.page[last.at] as Token).end };
}
