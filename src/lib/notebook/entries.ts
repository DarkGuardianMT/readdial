// The word notebook: every phrase whose meaning a reader opened by clicking a
// word, with the sentences it stood in. Pure functions (merging, limits,
// sorting, search), so they are unit-tested; storage is in store.ts.

import { phraseLabel, sentenceSpanAt, type Span } from '../phrases/locate';
import type { HelpLanguage, PageLanguage } from '../settings/schema';

/** One sentence a phrase was looked up in. */
export interface NotebookExample {
  /** The sentence, as the reader saw it (simplified or original). */
  sentence: string;
  /** Where the phrase's words are in `sentence`, to highlight them. */
  spans: Span[];
  /** The meaning and explanation the reader saw for this sentence. */
  meaning: string;
  explanation: string;
  /** The article's title and address; no address for pasted text. */
  title: string;
  url: string | null;
  /** When it was looked up last (ms since 1970). */
  seen: number;
}

export interface NotebookEntry {
  /** helpLanguage|pageLanguage|lemma, lower case: the same phrase in the same help language is one entry. */
  id: string;
  /** The dictionary form, e.g. "afhangen van". */
  lemma: string;
  pageLanguage: PageLanguage;
  helpLanguage: HelpLanguage;
  /** Newest first; at most MAX_EXAMPLES. The first one's meaning is the entry's. */
  examples: NotebookExample[];
  /** How often the reader opened this phrase. */
  lookups: number;
  added: number;
  /** When it was looked up last. */
  seen: number;
}

/** What one click gives: the phrase in the text it was found in. */
export interface Lookup {
  /** The paragraph the phrase is in. */
  text: string;
  /** The phrase's words in `text`. */
  spans: Span[];
  lemma: string;
  meaning: string;
  explanation: string;
  pageLanguage: PageLanguage;
  helpLanguage: HelpLanguage;
  title: string;
  url: string | null;
}

/** Sentences kept per entry. */
export const MAX_EXAMPLES = 3;
/** Entries kept; the ones looked up longest ago go first. A few MB at most. */
export const MAX_ENTRIES = 2000;
const MAX_SENTENCE = 400;
/** Context kept on each side of the phrase when a sentence is cut. */
const CONTEXT = 160;
const MAX_LEMMA = 80;
const MAX_MEANING = 200;
const MAX_EXPLANATION = 500;
const MAX_TITLE = 200;
const MAX_URL = 2000;

function clip(text: string, max: number): string {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= max ? tidy : `${tidy.slice(0, max - 1).trimEnd()}…`;
}

/** The key that makes two lookups the same entry. */
export function entryId(helpLanguage: string, pageLanguage: string, lemma: string): string {
  return `${helpLanguage}|${pageLanguage}|${lemma.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()}`;
}

/**
 * The sentence around the phrase, with the phrase's place in it. A very long
 * sentence is cut around the phrase, with "…" where it was cut. Null when the
 * spans do not fit the text.
 */
export function exampleSentence(text: string, spans: Span[]): { sentence: string; spans: Span[] } | null {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last || first.start < 0 || last.end > text.length || sorted.some((span) => span.end <= span.start)) {
    return null;
  }
  const around = sentenceSpanAt(text, first.start) ?? first;
  let start = Math.min(around.start, first.start);
  let end = Math.max(around.end, last.end);
  // Spaces at the edges are not part of the sentence.
  while (start < first.start && /\s/.test(text[start] ?? '')) start++;
  while (end > last.end && /\s/.test(text[end - 1] ?? '')) end--;
  let prefix = '';
  let suffix = '';
  if (end - start > MAX_SENTENCE) {
    const cutStart = Math.max(start, first.start - CONTEXT);
    const cutEnd = Math.min(end, Math.max(last.end + CONTEXT, cutStart + MAX_SENTENCE));
    if (cutStart > start) prefix = '…';
    if (cutEnd < end) suffix = '…';
    start = cutStart;
    end = cutEnd;
  }
  const shift = prefix.length - start;
  return {
    sentence: prefix + text.slice(start, end) + suffix,
    spans: sorted.map((span) => ({ start: span.start + shift, end: span.end + shift })),
  };
}

/** The notebook with one more lookup: a new entry, or one more count and sentence for a known one. */
export function addLookup(entries: NotebookEntry[], lookup: Lookup, now: number): NotebookEntry[] {
  const example = exampleSentence(lookup.text, lookup.spans);
  const lemma = clip(lookup.lemma || (example ? phraseLabel(lookup.text, lookup.spans) : ''), MAX_LEMMA);
  const meaning = clip(lookup.meaning, MAX_MEANING);
  if (!example || lemma === '' || meaning === '') return entries;
  const id = entryId(lookup.helpLanguage, lookup.pageLanguage, lemma);
  const added: NotebookExample = {
    ...example,
    meaning,
    explanation: clip(lookup.explanation, MAX_EXPLANATION),
    title: clip(lookup.title, MAX_TITLE),
    url: lookup.url && lookup.url.length <= MAX_URL ? lookup.url : null,
    seen: now,
  };
  const before = entries.find((entry) => entry.id === id);
  const entry: NotebookEntry = before
    ? {
        ...before,
        // The same sentence again moves to the front instead of showing twice.
        examples: [
          added,
          ...before.examples.filter((old) => old.sentence !== added.sentence || old.url !== added.url),
        ].slice(0, MAX_EXAMPLES),
        lookups: before.lookups + 1,
        seen: now,
      }
    : {
        id,
        lemma,
        pageLanguage: lookup.pageLanguage,
        helpLanguage: lookup.helpLanguage,
        examples: [added],
        lookups: 1,
        added: now,
        seen: now,
      };
  const rest = entries.filter((other) => other.id !== id);
  // Newest first; past the limit, the ones looked up longest ago go.
  return [entry, ...rest].slice(0, MAX_ENTRIES);
}

export function removeEntry(entries: NotebookEntry[], id: string): NotebookEntry[] {
  return entries.filter((entry) => entry.id !== id);
}

export type NotebookSort = 'newest' | 'most';

/** Entries in the chosen order, those that match the search only. */
export function listEntries(entries: NotebookEntry[], sort: NotebookSort, search = ''): NotebookEntry[] {
  const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = entries.filter((entry) => {
    if (words.length === 0) return true;
    const haystack = [
      entry.lemma,
      ...entry.examples.flatMap((example) => [example.meaning, example.sentence, example.title]),
    ]
      .join('\n')
      .toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  return found.sort((a, b) => (sort === 'most' ? b.lookups - a.lookups || b.seen - a.seen : b.seen - a.seen));
}

/** What storage held, made safe to show: anything that is not an entry is left out. */
export function readEntries(value: unknown): NotebookEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is NotebookEntry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof entry.id === 'string' &&
      typeof entry.lemma === 'string' &&
      typeof entry.lookups === 'number' &&
      typeof entry.seen === 'number' &&
      Array.isArray(entry.examples) &&
      entry.examples.length > 0,
  );
}
