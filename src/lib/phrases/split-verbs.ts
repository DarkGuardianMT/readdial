// Dutch separable verbs put their particle at the end of the clause: "De vraag
// neemt langzaam af" is "afnemen", not "nemen". A small model often misses a
// particle that comes several words later, and then gives the opposite
// meaning. This module finds such particles, so the model can be told, and
// completes a phrase whose dictionary form shows words it forgot to mark.
// Rules of thumb, not grammar: the model still decides, and nothing is added
// that is not in the same sentence.
// Pure module, unit-tested.

import { tokenize, type Located, type PhraseLike, type Token } from './locate';

/** Separable particles. "te" and "er" are not: they never form a verb. */
export const PARTICLES = new Set([
  'aan', 'achter', 'af', 'bij', 'binnen', 'buiten', 'dicht', 'door', 'heen', 'in', 'langs', 'los', 'mee', 'mis',
  'na', 'neer', 'om', 'onder', 'op', 'open', 'over', 'rond', 'samen', 'tegen', 'terecht', 'terug', 'thuis', 'toe',
  'uit', 'vast', 'voor', 'voorbij', 'voort', 'vrij', 'weg',
]);

/** After a particle at the end of its clause, a preposition often follows: "neemt af van", "loopt voor op". */
const PREPOSITIONS = new Set(['aan', 'bij', 'door', 'in', 'met', 'naar', 'om', 'op', 'over', 'tot', 'uit', 'van', 'voor']);

/** Words that start a new clause, so the particle before them ends one. */
const CLAUSE_STARTS = new Set([
  'als', 'dat', 'die', 'doordat', 'dus', 'en', 'hoewel', 'maar', 'nadat', 'of', 'om', 'omdat', 'terwijl', 'toen',
  'voordat', 'waarbij', 'waardoor', 'wanneer', 'want', 'zoals', 'zodat',
]);

/** Clicked words that are never the verb: no hint for them. */
const NOT_VERBS = new Set(['al', 'daar', 'de', 'een', 'er', 'het', 'hier', 'niet', 'ook', 'zo']);

/** Short words of a dictionary form that say nothing about where the phrase is. */
const SKIP_LEMMA_WORDS = new Set(['een', 'het', 'zich', 'iets', 'iemand', 'ergens']);

const normal = (word: string) => word.toLocaleLowerCase('nl');

/** True when the token at `index` ends a clause: punctuation, a clause word or a preposition follows. */
function endsClause(text: string, tokens: Token[], index: number): boolean {
  const token = tokens[index];
  const next = tokens[index + 1];
  if (!token) return false;
  if (!next || next.sentence !== token.sentence) return true;
  if (/[,;:()"“”‘’]/u.test(text.slice(token.end, next.start))) return true;
  const word = normal(next.word);
  return CLAUSE_STARTS.has(word) || PREPOSITIONS.has(word);
}

/** The clause surely ends after this token: punctuation or a clause word follows (a preposition may not). */
function clauseBreaksAfter(text: string, tokens: Token[], index: number): boolean {
  const token = tokens[index];
  const next = tokens[index + 1];
  if (!token || !next || next.sentence !== token.sentence) return true;
  return /[,;:()"“”‘’]/u.test(text.slice(token.end, next.start)) || CLAUSE_STARTS.has(normal(next.word));
}

/**
 * A particle later in the clicked word's clause that may belong to it as a
 * separable verb, e.g. "af" for a click on "neemt" in "neemt langzaam af,".
 * Null when there is none, or when the clicked word is a particle itself.
 */
export function splitVerbParticle(text: string, focus: number): string | null {
  return findSplitParticle(text, focus)?.word ?? null;
}

/** As splitVerbParticle, with the particle's token index. */
export function findSplitParticle(text: string, focus: number): { word: string; index: number } | null {
  const tokens = tokenize(text);
  const clicked = tokens.findIndex((token) => focus >= token.start && focus < token.end);
  const word = tokens[clicked];
  const clickedWord = normal(word?.word ?? '');
  if (!word || PARTICLES.has(clickedWord) || PREPOSITIONS.has(clickedWord) || CLAUSE_STARTS.has(clickedWord) || NOT_VERBS.has(clickedWord)) {
    return null;
  }
  for (let index = clicked + 1; index < tokens.length; index++) {
    const token = tokens[index] as Token;
    if (token.sentence !== word.sentence) break;
    if (PARTICLES.has(normal(token.word)) && endsClause(text, tokens, index)) return { word: token.word, index };
    if (clauseBreaksAfter(text, tokens, index)) break;
  }
  return null;
}

/** "komen" matches "komt" and "kwamen" does not: the stem without "-en" must start the word. */
function sameWord(lemmaWord: string, textWord: string): boolean {
  if (lemmaWord === textWord) return true;
  const stem = lemmaWord.endsWith('en') ? lemmaWord.slice(0, -2) : lemmaWord;
  return stem.length >= 3 && textWord.startsWith(stem);
}

/**
 * Adds words to a located phrase that its dictionary form shows it is missing:
 * - the particle of a split verb ("afnemen" for "neemt", with "af" later in the clause);
 * - other words of a fixed expression right next to it ("ten goede komen" for
 *   "ten goede" before "komt"; "op de kaart zetten" for "op de kaart" before "te zetten").
 * Words that belong to another phrase (`taken`) are never added.
 */
export function completePhrase<P extends PhraseLike & { lemma: string }>(
  text: string,
  phrase: Located<P>,
  taken: ReadonlySet<number> = new Set(),
): Located<P> {
  const tokens = tokenize(text);
  const own = new Set(phrase.tokens);
  const first = Math.min(...phrase.tokens);
  const sentence = tokens[first]?.sentence;
  if (sentence === undefined) return phrase;
  const words = (indices: Iterable<number>) => [...indices].map((index) => normal(tokens[index]?.word ?? ''));
  const free = (index: number) => !own.has(index) && !taken.has(index) && tokens[index]?.sentence === sentence;
  const lemma = tokenize(phrase.lemma).map((token) => normal(token.word));

  // The particle at the front of the dictionary form, written apart later in the clause.
  const head = lemma[0] ?? '';
  const particle = [...PARTICLES].find((candidate) => head.startsWith(candidate) && head.length > candidate.length + 2);
  if (particle && !words(own).some((word) => word === particle || word.startsWith(particle))) {
    for (let index = first + 1; index < tokens.length && tokens[index]?.sentence === sentence; index++) {
      if (free(index) && normal(tokens[index]?.word ?? '') === particle && endsClause(text, tokens, index)) {
        own.add(index);
        break;
      }
    }
  }

  // Other words of the dictionary form, at most three words before or after the phrase.
  for (const lemmaWord of lemma.slice(particle ? 1 : 0)) {
    if (lemmaWord.length < 3 || SKIP_LEMMA_WORDS.has(lemmaWord)) continue;
    if (words(own).some((word) => sameWord(lemmaWord, word))) continue;
    const low = Math.min(...own);
    const high = Math.max(...own);
    const near = [high + 1, high + 2, high + 3, low - 1, low - 2, low - 3];
    const found = near.find((index) => free(index) && sameWord(lemmaWord, normal(tokens[index]?.word ?? '')));
    if (found !== undefined) own.add(found);
  }

  if (own.size === phrase.tokens.length) return phrase;
  return withTokens(text, phrase, own);
}

/** The phrase covering exactly these token indices, with its spans worked out again. */
export function withTokens<P extends PhraseLike>(text: string, phrase: Located<P>, indices: Iterable<number>): Located<P> {
  const tokens = tokenize(text);
  const own = new Set(indices);
  const sorted = [...own].sort((a, b) => a - b);
  // Neighbouring words make one span, as for the model's own parts.
  const spans: { start: number; end: number }[] = [];
  for (const index of sorted) {
    const token = tokens[index] as Token;
    const previous = spans[spans.length - 1];
    if (previous && own.has(index - 1)) previous.end = token.end;
    else spans.push({ start: token.start, end: token.end });
  }
  return { ...phrase, tokens: sorted, spans };
}
