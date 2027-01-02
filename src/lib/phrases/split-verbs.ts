// Dutch separable verbs put their particle at the end of the clause: "De vraag
// neemt langzaam af" is "afnemen", not "nemen". A small model often misses a
// particle that comes several words later, and then gives the opposite
// meaning. This module finds such particles, so the model can be told, and
// completes a phrase whose dictionary form shows words it forgot to mark.
// Rules of thumb, not grammar: the model still decides, and nothing is added
// that is not in the same sentence. The word lists are per page language; a
// language without them gets no particle hints and no completed phrases.
// Pure module, unit-tested.

import type { PageLanguage } from '../settings/schema';
import { tokenize, type Located, type PhraseLike, type Token } from './locate';

interface SplitVerbRules {
  /** Separable particles. */
  particles: ReadonlySet<string>;
  /** After a particle at the end of its clause, a preposition often follows. */
  prepositions: ReadonlySet<string>;
  /** Words that start a new clause, so the particle before them ends one. */
  clauseStarts: ReadonlySet<string>;
  /** Clicked words that are never the verb: no hint for them. */
  notVerbs: ReadonlySet<string>;
  /** Short words of a dictionary form that say nothing about where the phrase is. */
  skipLemmaWords: ReadonlySet<string>;
  /** The ending of a dictionary form that inflected forms drop: "komen" → "komt". */
  infinitiveEnding: string;
}

export const SPLIT_VERB_RULES: Record<PageLanguage, SplitVerbRules | null> = {
  nl: {
    // "te" and "er" are not particles: they never form a verb.
    particles: new Set([
      'aan', 'achter', 'af', 'bij', 'binnen', 'buiten', 'dicht', 'door', 'heen', 'in', 'langs', 'los', 'mee', 'mis',
      'na', 'neer', 'om', 'onder', 'op', 'open', 'over', 'rond', 'samen', 'tegen', 'terecht', 'terug', 'thuis', 'toe',
      'uit', 'vast', 'voor', 'voorbij', 'voort', 'vrij', 'weg',
    ]),
    // "neemt af van", "loopt voor op".
    prepositions: new Set(['aan', 'bij', 'door', 'in', 'met', 'naar', 'om', 'op', 'over', 'tot', 'uit', 'van', 'voor']),
    clauseStarts: new Set([
      'als', 'dat', 'die', 'doordat', 'dus', 'en', 'hoewel', 'maar', 'nadat', 'of', 'om', 'omdat', 'terwijl', 'toen',
      'voordat', 'waarbij', 'waardoor', 'wanneer', 'want', 'zoals', 'zodat',
    ]),
    notVerbs: new Set(['al', 'daar', 'de', 'een', 'er', 'het', 'hier', 'niet', 'ook', 'zo']),
    skipLemmaWords: new Set(['een', 'het', 'zich', 'iets', 'iemand', 'ergens']),
    infinitiveEnding: 'en',
  },
  // English phrasal verbs: no hints yet, decided after the cloud and local
  // measurements. This also turns off completing a phrase from its
  // dictionary form.
  en: null,
};

const normal = (word: string, language: PageLanguage) => word.toLocaleLowerCase(language);

/** True when the token at `index` ends a clause: punctuation, a clause word or a preposition follows. */
function endsClause(text: string, tokens: Token[], index: number, rules: SplitVerbRules, language: PageLanguage): boolean {
  const token = tokens[index];
  const next = tokens[index + 1];
  if (!token) return false;
  if (!next || next.sentence !== token.sentence) return true;
  if (/[,;:()"“”‘’]/u.test(text.slice(token.end, next.start))) return true;
  const word = normal(next.word, language);
  return rules.clauseStarts.has(word) || rules.prepositions.has(word);
}

/** The clause surely ends after this token: punctuation or a clause word follows (a preposition may not). */
function clauseBreaksAfter(text: string, tokens: Token[], index: number, rules: SplitVerbRules, language: PageLanguage): boolean {
  const token = tokens[index];
  const next = tokens[index + 1];
  if (!token || !next || next.sentence !== token.sentence) return true;
  return /[,;:()"“”‘’]/u.test(text.slice(token.end, next.start)) || rules.clauseStarts.has(normal(next.word, language));
}

/**
 * A particle later in the clicked word's clause that may belong to it as a
 * separable verb, e.g. "af" for a click on "neemt" in "neemt langzaam af,".
 * Null when there is none, or when the clicked word is a particle itself.
 */
export function splitVerbParticle(text: string, focus: number, language: PageLanguage): string | null {
  return findSplitParticle(text, focus, language)?.word ?? null;
}

/** As splitVerbParticle, with the particle's token index. */
export function findSplitParticle(text: string, focus: number, language: PageLanguage): { word: string; index: number } | null {
  const rules = SPLIT_VERB_RULES[language];
  if (!rules) return null;
  const tokens = tokenize(text);
  const clicked = tokens.findIndex((token) => focus >= token.start && focus < token.end);
  const word = tokens[clicked];
  const clickedWord = normal(word?.word ?? '', language);
  if (
    !word ||
    rules.particles.has(clickedWord) ||
    rules.prepositions.has(clickedWord) ||
    rules.clauseStarts.has(clickedWord) ||
    rules.notVerbs.has(clickedWord)
  ) {
    return null;
  }
  for (let index = clicked + 1; index < tokens.length; index++) {
    const token = tokens[index] as Token;
    if (token.sentence !== word.sentence) break;
    if (rules.particles.has(normal(token.word, language)) && endsClause(text, tokens, index, rules, language)) {
      return { word: token.word, index };
    }
    if (clauseBreaksAfter(text, tokens, index, rules, language)) break;
  }
  return null;
}

/** "komen" matches "komt" and "kwamen" does not: the stem without the infinitive ending must start the word. */
function sameWord(lemmaWord: string, textWord: string, rules: SplitVerbRules): boolean {
  if (lemmaWord === textWord) return true;
  const ending = rules.infinitiveEnding;
  const stem = lemmaWord.endsWith(ending) ? lemmaWord.slice(0, -ending.length) : lemmaWord;
  return stem.length >= 3 && textWord.startsWith(stem);
}

/**
 * Adds words to a located phrase that its dictionary form shows it is missing:
 * - the particle of a split verb ("afnemen" for "neemt", with "af" later in the clause);
 * - other words of a fixed expression right next to it ("ten goede komen" for
 *   "ten goede" before "komt"; "op de kaart zetten" for "op de kaart" before "te zetten").
 * In a language without split-verb rules (English) only the last word of the
 * dictionary form is added, and only right after the phrase: "of" for "fell
 * short" with "fall short of".
 * Words that belong to another phrase (`taken`) are never added.
 */
export function completePhrase<P extends PhraseLike & { lemma: string }>(
  text: string,
  phrase: Located<P>,
  language: PageLanguage,
  taken: ReadonlySet<number> = new Set(),
): Located<P> {
  const rules = SPLIT_VERB_RULES[language];
  const tokens = tokenize(text);
  if (!rules) return withLastLemmaWord(text, tokens, phrase, language, taken);
  const own = new Set(phrase.tokens);
  const first = Math.min(...phrase.tokens);
  const sentence = tokens[first]?.sentence;
  if (sentence === undefined) return phrase;
  const lower = (word: string) => normal(word, language);
  const words = (indices: Iterable<number>) => [...indices].map((index) => lower(tokens[index]?.word ?? ''));
  const free = (index: number) => !own.has(index) && !taken.has(index) && tokens[index]?.sentence === sentence;
  const lemma = tokenize(phrase.lemma).map((token) => lower(token.word));

  // The particle at the front of the dictionary form, written apart later in the clause.
  const head = lemma[0] ?? '';
  const particle = [...rules.particles].find((candidate) => head.startsWith(candidate) && head.length > candidate.length + 2);
  if (particle && !words(own).some((word) => word === particle || word.startsWith(particle))) {
    for (let index = first + 1; index < tokens.length && tokens[index]?.sentence === sentence; index++) {
      if (free(index) && lower(tokens[index]?.word ?? '') === particle && endsClause(text, tokens, index, rules, language)) {
        own.add(index);
        break;
      }
    }
  }

  // Other words of the dictionary form, at most three words before or after the phrase.
  for (const lemmaWord of lemma.slice(particle ? 1 : 0)) {
    if (lemmaWord.length < 3 || rules.skipLemmaWords.has(lemmaWord)) continue;
    if (words(own).some((word) => sameWord(lemmaWord, word, rules))) continue;
    const low = Math.min(...own);
    const high = Math.max(...own);
    const near = [high + 1, high + 2, high + 3, low - 1, low - 2, low - 3];
    const found = near.find((index) => free(index) && sameWord(lemmaWord, lower(tokens[index]?.word ?? ''), rules));
    if (found !== undefined) own.add(found);
  }

  if (own.size === phrase.tokens.length) return phrase;
  return withTokens(text, phrase, own);
}

/** The phrase with the next word of the text, when its dictionary form ends with that word and the phrase lacks it. */
function withLastLemmaWord<P extends PhraseLike & { lemma: string }>(
  text: string,
  tokens: Token[],
  phrase: Located<P>,
  language: PageLanguage,
  taken: ReadonlySet<number>,
): Located<P> {
  const lemma = tokenize(phrase.lemma).map((token) => normal(token.word, language));
  const last = Math.max(...phrase.tokens);
  const next = tokens[last + 1];
  const wanted = lemma[lemma.length - 1];
  if (lemma.length < 2 || !next || taken.has(last + 1) || next.sentence !== tokens[last]?.sentence) return phrase;
  if (normal(next.word, language) !== wanted) return phrase;
  if (phrase.tokens.some((index) => normal(tokens[index]?.word ?? '', language) === wanted)) return phrase;
  // Only when nothing but a space stands between them.
  if (text.slice(tokens[last]?.end, next.start).trim() !== '') return phrase;
  return withTokens(text, phrase, [...phrase.tokens, last + 1]);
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
