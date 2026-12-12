// Finds the words a model named ("parts") in the paragraph text, so the side
// panel can underline them. Anything that cannot be found is left out: no
// underline is better than an underline in the wrong place.
// Pure module, unit-tested.

export interface Span {
  start: number;
  end: number;
}

export interface Token extends Span {
  word: string;
  /** Index of the sentence this word belongs to. */
  sentence: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
// A full stop counts only when a space follows: "9.23 uur" is one sentence.
const SENTENCE_END = /[.!?][^\p{L}\p{N}]*\s/u;

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let sentence = 0;
  let last = 0;
  for (const match of text.matchAll(WORD)) {
    const start = match.index;
    if (tokens.length > 0 && SENTENCE_END.test(text.slice(last, start))) sentence++;
    tokens.push({ word: match[0], start, end: start + match[0].length, sentence });
    last = start + match[0].length;
  }
  return tokens;
}

function normalize(word: string): string {
  return word.toLocaleLowerCase('nl').replace(/’/g, "'");
}

/**
 * Token indices of each part, found in order and inside one sentence.
 * A part may be several words ("op de kaart"). Returns null when the parts
 * cannot all be found, or when one of them would reuse a taken word.
 */
export function findParts(tokens: Token[], parts: string[], taken: ReadonlySet<number> = new Set()): number[][] | null {
  const wanted = parts.map((part) => tokenize(part).map((token) => normalize(token.word))).filter((words) => words.length > 0);
  if (wanted.length === 0) return null;

  const matchAt = (words: string[], at: number): boolean =>
    words.every((word, offset) => {
      const token = tokens[at + offset];
      return token !== undefined && !taken.has(at + offset) && normalize(token.word) === word;
    });

  const first = wanted[0];
  if (!first) return null;
  for (let start = 0; start < tokens.length; start++) {
    if (!matchAt(first, start)) continue;
    const sentence = tokens[start]?.sentence;
    const found: number[][] = [range(start, first.length)];
    let next = start + first.length;
    for (const words of wanted.slice(1)) {
      let at = next;
      while (at < tokens.length && tokens[at]?.sentence === sentence && !matchAt(words, at)) at++;
      if (at >= tokens.length || tokens[at]?.sentence !== sentence) break;
      found.push(range(at, words.length));
      next = at + words.length;
    }
    if (found.length === wanted.length) return found;
  }
  return null;
}

function range(start: number, length: number): number[] {
  return Array.from({ length }, (_, i) => start + i);
}

export interface PhraseLike {
  parts: string[];
}

export type Located<P extends PhraseLike> = P & {
  /** Character ranges of the parts in the text; adjacent words of one part are joined. */
  spans: Span[];
  /** Token indices the phrase covers. */
  tokens: number[];
};

/**
 * Locates phrases in the text, in the order given. A phrase is dropped when
 * its parts are not in the text or overlap a phrase that was placed earlier.
 */
export function locatePhrases<P extends PhraseLike>(text: string, phrases: P[], already: Located<P>[] = []): Located<P>[] {
  const tokens = tokenize(text);
  const taken = new Set(already.flatMap((phrase) => phrase.tokens));
  const located: Located<P>[] = [];
  for (const phrase of phrases) {
    const parts = findParts(tokens, phrase.parts, taken);
    if (!parts) continue;
    const indices = parts.flat();
    indices.forEach((index) => taken.add(index));
    const spans = parts.map((part) => ({
      start: tokens[part[0] ?? 0]?.start ?? 0,
      end: tokens[part[part.length - 1] ?? 0]?.end ?? 0,
    }));
    located.push({ ...phrase, spans, tokens: indices });
  }
  return located;
}

/** `current` followed by the phrases of `extra` that share no word with any phrase before them. */
export function mergePhrases<P extends PhraseLike>(current: Located<P>[], extra: Located<P>[]): Located<P>[] {
  const taken = new Set(current.flatMap((phrase) => phrase.tokens));
  const merged = [...current];
  for (const phrase of extra) {
    if (phrase.tokens.some((index) => taken.has(index))) continue;
    phrase.tokens.forEach((index) => taken.add(index));
    merged.push(phrase);
  }
  return merged;
}

/** The phrase that covers this character offset, if any. */
export function phraseAt<P extends PhraseLike>(phrases: Located<P>[], offset: number): Located<P> | undefined {
  return phrases.find((phrase) => phrase.spans.some((span) => offset >= span.start && offset < span.end));
}

/** The word at a character offset (a click lands between letters). */
export function wordAt(text: string, offset: number): Token | undefined {
  return tokenize(text).find((token) => offset >= token.start && offset < token.end);
}

/** The sentence around a character offset, trimmed. */
export function sentenceAt(text: string, offset: number): string {
  const tokens = tokenize(text);
  const word = tokens.find((token) => offset >= token.start && offset < token.end);
  if (!word) return '';
  const inSentence = tokens.filter((token) => token.sentence === word.sentence);
  const first = inSentence[0];
  const last = inSentence[inSentence.length - 1];
  if (!first || !last) return '';
  // Keep the closing punctuation of the sentence.
  const end = /^[^\p{L}\p{N}]*?[.!?]/u.exec(text.slice(last.end))?.[0].length ?? 0;
  return text.slice(first.start, last.end + end).trim();
}

export interface Segment {
  text: string;
  /** Index into the located phrases, for words that belong to one. */
  phrase?: number;
}

/** Splits the text into plain runs and phrase parts, in order; joined they give the text back. */
export function segmentText(text: string, phrases: { spans: Span[] }[]): Segment[] {
  const marks = phrases
    .flatMap((phrase, index) => phrase.spans.map((span) => ({ ...span, phrase: index })))
    .sort((a, b) => a.start - b.start);
  const segments: Segment[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start < at) continue;
    if (mark.start > at) segments.push({ text: text.slice(at, mark.start) });
    segments.push({ text: text.slice(mark.start, mark.end), phrase: mark.phrase });
    at = mark.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at) });
  return segments;
}

/**
 * How a phrase is shown: its words as they stand in the text, with "…" only
 * where other words come in between ("hangt … af", but "op de kaart te zetten").
 */
export function phraseLabel(text: string, spans: Span[]): string {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let label = '';
  let previous: Span | undefined;
  for (const span of sorted) {
    if (previous) {
      const between = text.slice(previous.end, span.start);
      label += between.trim() === '' ? between : ' … ';
    }
    label += text.slice(span.start, span.end);
    previous = span;
  }
  return label;
}
