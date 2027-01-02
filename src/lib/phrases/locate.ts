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

/**
 * Matching the model's parts to the page needs no page language: only
 * Turkish, Azerbaijani and Lithuanian lower-case differently from the
 * default, and none of them is a page language. For Dutch and English this
 * gives exactly what toLocaleLowerCase('nl') gave.
 */
function normalize(word: string): string {
  return word.toLowerCase().replace(/’/g, "'");
}

/**
 * Token indices of each part, found in order and inside one sentence.
 * A part may be several words ("op de kaart"). Returns null when the parts
 * cannot all be found, or when one of them would reuse a taken word.
 * With `mustInclude`, only a place that covers that token counts: a word can
 * be in the paragraph twice, and the reader clicked one of them.
 */
export function findParts(
  tokens: Token[],
  parts: string[],
  taken: ReadonlySet<number> = new Set(),
  mustInclude?: number,
): number[][] | null {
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
    if (found.length !== wanted.length) continue;
    if (mustInclude === undefined || found.some((part) => part.includes(mustInclude))) return found;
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
 * With `focus` (the clicked character offset), the first phrase that can be
 * placed on the clicked word is placed there, not where its words occur first.
 */
export function locatePhrases<P extends PhraseLike>(
  text: string,
  phrases: P[],
  already: Located<P>[] = [],
  focus?: number,
): Located<P>[] {
  const tokens = tokenize(text);
  const taken = new Set(already.flatMap((phrase) => phrase.tokens));
  const clicked = focus === undefined ? -1 : tokens.findIndex((token) => focus >= token.start && focus < token.end);
  let clickedFree = clicked >= 0 && !taken.has(clicked);
  const located: Located<P>[] = [];
  for (const phrase of phrases) {
    const atClick = clickedFree ? findParts(tokens, phrase.parts, taken, clicked) : null;
    const parts = atClick ?? findParts(tokens, phrase.parts, taken);
    if (atClick || parts?.some((part) => part.includes(clicked))) clickedFree = false;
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
  const span = sentenceSpanAt(text, offset);
  return span ? text.slice(span.start, span.end).trim() : '';
}

/**
 * The clicked word in square brackets with a few words around it, when the
 * same word is in its sentence more than once: "if you [pay] in you should".
 * Null when it is there once, so the word alone says which one was clicked.
 */
export function placeOfRepeatedWord(text: string, offset: number): string | null {
  const tokens = tokenize(text);
  const at = tokens.findIndex((token) => offset >= token.start && offset < token.end);
  const word = tokens[at];
  if (!word) return null;
  const inSentence = (token: Token | undefined): token is Token => token?.sentence === word.sentence;
  const same = tokens.filter((token) => inSentence(token) && normalize(token.word) === normalize(word.word));
  if (same.length < 2) return null;
  const around = tokens.slice(Math.max(0, at - WORDS_AROUND), at + WORDS_AROUND + 1).filter(inSentence);
  const start = around[0]?.start ?? word.start;
  const end = around[around.length - 1]?.end ?? word.end;
  return `${text.slice(start, word.start)}[${text.slice(word.start, word.end)}]${text.slice(word.end, end)}`;
}
const WORDS_AROUND = 5;

/** Where the sentence around a character offset starts and ends, with its closing punctuation. */
export function sentenceSpanAt(text: string, offset: number): Span | null {
  const tokens = tokenize(text);
  const word = tokens.find((token) => offset >= token.start && offset < token.end);
  if (!word) return null;
  const inSentence = tokens.filter((token) => token.sentence === word.sentence);
  const first = inSentence[0];
  const last = inSentence[inSentence.length - 1];
  if (!first || !last) return null;
  // Keep the closing punctuation of the sentence.
  const end = /^[^\p{L}\p{N}]*?[.!?]/u.exec(text.slice(last.end))?.[0].length ?? 0;
  return { start: first.start, end: last.end + end };
}

export interface Segment {
  text: string;
  /** Index into the located phrases, for words that belong to one. */
  phrase?: number;
  /** Inside the highlighted sentence (the one the reader clicked in). */
  inSentence?: boolean;
  /** The word the keyboard cursor is on. */
  cursor?: boolean;
}

/** Splits the text into plain runs and phrase parts, in order; joined they give the text back. */
export function segmentText(
  text: string,
  phrases: { spans: Span[] }[],
  sentence?: Span | null,
  /** The word the keyboard cursor is on, if any. */
  cursor?: Span | null,
): Segment[] {
  const segments = phraseSegments(text, phrases);
  if (!sentence && !cursor) return segments;
  const inside = (span: Span | null | undefined, start: number, end: number) =>
    !!span && start >= span.start && end <= span.end;
  // Plain text is cut where the sentence and the cursor word start and end; phrases stay whole.
  const result: Segment[] = [];
  let at = 0;
  for (const segment of segments) {
    const start = at;
    const end = at + segment.text.length;
    at = end;
    if (segment.phrase !== undefined) {
      const marked: Segment = { ...segment };
      if (inside(sentence, start, end)) marked.inSentence = true;
      if (cursor && cursor.start < end && cursor.end > start) marked.cursor = true;
      result.push(marked);
      continue;
    }
    const edges = [sentence?.start, sentence?.end, cursor?.start, cursor?.end].filter(
      (edge): edge is number => edge !== undefined && edge > start && edge < end,
    );
    const cuts = [start, ...new Set(edges.sort((x, y) => x - y)), end];
    for (let i = 0; i < cuts.length - 1; i++) {
      const from = cuts[i] as number;
      const to = cuts[i + 1] as number;
      const piece: Segment = { text: text.slice(from, to) };
      if (inside(sentence, from, to)) piece.inSentence = true;
      if (inside(cursor, from, to)) piece.cursor = true;
      result.push(piece);
    }
  }
  return result;
}

/** The start of the word a key moves the cursor to: arrows step a word, Home and End jump. Null for other keys. */
export function stepWord(text: string, from: number | null, key: string): number | null {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;
  const at = from === null ? -1 : tokens.findIndex((token) => from >= token.start && from < token.end);
  const last = tokens.length - 1;
  const to =
    key === 'ArrowRight' ? (at < 0 ? 0 : Math.min(at + 1, last))
    : key === 'ArrowLeft' ? (at < 0 ? 0 : Math.max(at - 1, 0))
    : key === 'Home' ? 0
    : key === 'End' ? last
    : null;
  return to === null ? null : (tokens[to]?.start ?? null);
}

function phraseSegments(text: string, phrases: { spans: Span[] }[]): Segment[] {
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
