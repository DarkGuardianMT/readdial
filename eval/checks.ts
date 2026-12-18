// Automatic checks that compare an original paragraph with its simplified
// version. They need no model and no network. They are hints for the human
// reviewer (see CHECKLIST.md), not final scores: only a person decides
// whether the meaning changed.

import type { EvalLanguage } from './items';
import { lostMeaning, type MeaningLoss } from './meaning-loss';

export type Score = 0 | 1 | 2;

// ---------------------------------------------------------------------------
// Words and sentences

const WORD_PATTERN = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

export function words(text: string): string[] {
  return text.match(WORD_PATTERN) ?? [];
}

/** Splits on . ! ? and : followed by a capital letter, and on line breaks. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"“‘'(])|(?<=:)\s+(?=\p{Lu})|\n+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => words(sentence).length > 0);
}

export interface TextStats {
  sentences: number;
  words: number;
  /** Average number of words per sentence. */
  wordsPerSentence: number;
  /** Average number of letters per word. */
  lettersPerWord: number;
  /** Share of words with 13 or more letters (long Dutch compounds), 0–1. */
  longWordShare: number;
}

export function textStats(text: string): TextStats {
  const allWords = words(text);
  const sentenceCount = Math.max(1, sentences(text).length);
  const letters = allWords.reduce((sum, word) => sum + word.replace(/[^\p{L}]/gu, '').length, 0);
  const longWords = allWords.filter((word) => word.replace(/[^\p{L}]/gu, '').length >= 13).length;
  const wordCount = allWords.length;
  return {
    sentences: sentenceCount,
    words: wordCount,
    wordsPerSentence: wordCount / sentenceCount,
    lettersPerWord: wordCount === 0 ? 0 : letters / wordCount,
    longWordShare: wordCount === 0 ? 0 : longWords / wordCount,
  };
}

// ---------------------------------------------------------------------------
// Numbers, dates and amounts (checklist question 3)

// "een" is left out on purpose: it is almost always the article "a".
const NUMBER_WORDS: Record<string, number> = {
  twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10,
  elf: 11, twaalf: 12, dertien: 13, veertien: 14, vijftien: 15, zestien: 16,
  zeventien: 17, achttien: 18, negentien: 19, twintig: 20, dertig: 30, veertig: 40,
  vijftig: 50, zestig: 60, zeventig: 70, tachtig: 80, negentig: 90, honderd: 100,
  duizend: 1000,
};
// "one" is left out like "een": "one of", "the one", "a" → "one" say little.
const ENGLISH_NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  thousand: 1000,
};
const NUMBER_WORDS_BY_LANGUAGE: Record<EvalLanguage, Record<string, number>> = { nl: NUMBER_WORDS, en: ENGLISH_NUMBER_WORDS };

/**
 * Every number in the text, normalised so that the same value written in a
 * slightly different way still matches: "03.00" and "3:00" both become "3.00",
 * and "vijftien" becomes "15".
 */
export function extractNumbers(text: string, language: EvalLanguage = 'nl'): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\d+(?:[.,:]\d+)*/g)) {
    // English thousands separator: "10,930" is 10930.
    const raw = language === 'en' && /^\d{1,3}(?:,\d{3})+$/.test(match[0]) ? match[0].replace(/,/g, '') : match[0];
    // Drop leading zeros of the first part only ("03.00" → "3.00").
    found.push(raw.replace(/:/g, '.').replace(/^0+(?=\d)/, ''));
  }
  for (const word of words(text.toLowerCase())) {
    const value = NUMBER_WORDS_BY_LANGUAGE[language][word];
    if (value !== undefined) found.push(String(value));
  }
  return found.sort();
}

/** Items of `a` that are not in `b`, counting duplicates. */
function multisetMinus(a: string[], b: string[]): string[] {
  const left = [...b];
  const missing: string[] = [];
  for (const item of a) {
    const index = left.indexOf(item);
    if (index === -1) missing.push(item);
    else left.splice(index, 1);
  }
  return missing;
}

export interface NumberCheck {
  original: string[];
  output: string[];
  /** In the original, not in the output. */
  missing: string[];
  /** In the output, not in the original. */
  added: string[];
  /**
   * Suggested score: 2 nothing missing or added, 1 something was only left out,
   * 0 something new appeared (usually a changed number).
   */
  score: Score;
}

export function checkNumbers(original: string, output: string, language: EvalLanguage = 'nl'): NumberCheck {
  const a = extractNumbers(original, language);
  const b = extractNumbers(output, language);
  const missing = multisetMinus(a, b);
  const added = multisetMinus(b, a);
  const score: Score = added.length > 0 ? 0 : missing.length > 0 ? 1 : 2;
  return { original: a, output: b, missing, added, score };
}

// ---------------------------------------------------------------------------
// Negations and conditions (checklist question 4)

const NEGATION_WORDS = new Set(['niet', 'geen', 'nooit', 'niemand', 'niets', 'nergens', 'noch']);
const CONDITION_WORDS = new Set(['als', 'tenzij', 'indien', 'mits', 'zolang', 'ingeval', 'wanneer']);
// "n't" counts as "not": "don't" and "do not" are the same negation.
const ENGLISH_NEGATION_WORDS = new Set(['not', 'no', 'never', 'nobody', 'nothing', 'none', 'nowhere', 'neither', 'nor', 'cannot']);
const ENGLISH_CONDITION_WORDS = new Set(['if', 'unless', 'provided', 'providing']);

const NEGATIONS_BY_LANGUAGE: Record<EvalLanguage, Set<string>> = { nl: NEGATION_WORDS, en: ENGLISH_NEGATION_WORDS };
const CONDITIONS_BY_LANGUAGE: Record<EvalLanguage, Set<string>> = { nl: CONDITION_WORDS, en: ENGLISH_CONDITION_WORDS };

function countWords(text: string, set: Set<string>, language: EvalLanguage = 'nl'): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const raw of words(text.toLowerCase())) {
    const word = language === 'en' && /n['’]t$/.test(raw) ? 'not' : raw;
    if (set.has(word)) counts[word] = (counts[word] ?? 0) + 1;
  }
  return counts;
}

function total(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/**
 * Counts conditions: condition words, plus the question form
 * "Heeft u …? Dan …" that Dutch government texts use a lot.
 */
export function countConditions(text: string, language: EvalLanguage = 'nl'): number {
  if (language === 'en') {
    const phrases = (text.match(/\bas long as\b|\?\s+Then\b/gi) ?? []).length;
    return total(countWords(text, ENGLISH_CONDITION_WORDS, language)) + phrases;
  }
  const questionThen = text.match(/\?\s+Dan\b/g)?.length ?? 0;
  return total(countWords(text, CONDITION_WORDS)) + questionThen;
}

export interface MeaningCheck {
  negations: { original: number; output: number; originalWords: Record<string, number>; outputWords: Record<string, number> };
  conditions: { original: number; output: number };
  /** True when either count changed: a human should look closely. */
  changed: boolean;
  /** The refined check (meaning-loss.ts): meaning words the output lost; fewer false alarms. */
  lost: MeaningLoss[];
}

export function checkNegationsAndConditions(original: string, output: string, language: EvalLanguage = 'nl'): MeaningCheck {
  const originalWords = countWords(original, NEGATIONS_BY_LANGUAGE[language], language);
  const outputWords = countWords(output, NEGATIONS_BY_LANGUAGE[language], language);
  const negations = {
    original: total(originalWords),
    output: total(outputWords),
    originalWords,
    outputWords,
  };
  const conditions = { original: countConditions(original, language), output: countConditions(output, language) };
  return {
    negations,
    conditions,
    changed: negations.original !== negations.output || conditions.original !== conditions.output,
    lost: lostMeaning(original, output, language),
  };
}

// ---------------------------------------------------------------------------
// Language and format (checklist question 2, plus obvious failures)

const DUTCH_WORDS = new Set([
  'de', 'het', 'een', 'en', 'van', 'in', 'is', 'op', 'dat', 'die', 'te', 'voor', 'met', 'zijn',
  'niet', 'er', 'aan', 'ook', 'als', 'je', 'u', 'ze', 'wordt', 'worden', 'kan', 'kunnen', 'naar',
  'om', 'bij', 'maar', 'of', 'dan', 'nog', 'al', 'heeft', 'hebben', 'uit', 'door', 'over', 'deze',
  'dit', 'wat', 'moet', 'moeten', 'mag', 'mogen', 'geen', 'zich', 'hun', 'wij', 'we', 'was', 'werd',
  'meer', 'veel', 'tot', 'na', 'jaar', 'waar', 'wil', 'gaat', 'nu',
]);
const ENGLISH_WORDS = new Set([
  'the', 'and', 'of', 'to', 'is', 'are', 'was', 'that', 'it', 'for', 'with', 'on', 'this', 'by',
  'from', 'they', 'not', 'be', 'have', 'has', 'which', 'their', 'will', 'can', 'here',
]);

/**
 * For looksEnglish only: a wider list, with words Dutch shares ("in", "is",
 * "was"). ENGLISH_WORDS stays as it was, so the Dutch test does not change.
 */
const ENGLISH_COMMON_WORDS = new Set([
  ...ENGLISH_WORDS,
  'a', 'an', 'in', 'were', 'been', 'had', 'you', 'your', 'he', 'she', 'his', 'her', 'we', 'our', 'at', 'as', 'or',
  'if', 'but', 'would', 'should', 'there', 'who', 'what', 'when', 'after', 'about', 'more', 'than', 'also', 'its',
  'may', 'might', 'do', 'does', 'did', 'into', 'out', 'all', 'other', 'some', 'any', 'these', 'said',
]);

export interface LanguageCheck {
  /** Share of words that are common Dutch words, 0–1. */
  dutchShare: number;
  englishShare: number;
  looksDutch: boolean;
  /** The same test the other way round. */
  looksEnglish: boolean;
  /** Looks like the language the paragraph should be in. */
  looksExpected: boolean;
}

export function checkLanguage(text: string, expected: EvalLanguage = 'nl'): LanguageCheck {
  const all = words(text.toLowerCase());
  if (all.length === 0) return { dutchShare: 0, englishShare: 0, looksDutch: false, looksEnglish: false, looksExpected: false };
  const dutch = all.filter((word) => DUTCH_WORDS.has(word)).length / all.length;
  const english = all.filter((word) => ENGLISH_WORDS.has(word)).length / all.length;
  const looksDutch = dutch >= 0.15 && dutch > english * 2;
  const common = all.filter((word) => ENGLISH_COMMON_WORDS.has(word)).length / all.length;
  const looksEnglish = common >= 0.2 && common > dutch * 2;
  return { dutchShare: dutch, englishShare: english, looksDutch, looksEnglish, looksExpected: expected === 'en' ? looksEnglish : looksDutch };
}

/** Signs that the model added something around the paragraph. */
export function formatProblems(output: string): string[] {
  const problems: string[] = [];
  if (/^(hier is|hieronder|here is|here's|sure|natuurlijk|vereenvoudigde)/i.test(output.trim())) {
    problems.push('starts with an introduction');
  }
  if (/\*\*|^#+\s|^[-*]\s/m.test(output)) problems.push('contains Markdown');
  if (/\n\s*\n/.test(output.trim())) problems.push('more than one paragraph');
  return problems;
}

// ---------------------------------------------------------------------------
// Everything for one paragraph

export interface ParagraphChecks {
  before: TextStats;
  after: TextStats;
  /** Output length divided by original length, in characters. */
  lengthRatio: number;
  numbers: NumberCheck;
  meaning: MeaningCheck;
  language: LanguageCheck;
  format: string[];
}

export function runChecks(original: string, output: string, language: EvalLanguage = 'nl'): ParagraphChecks {
  return {
    before: textStats(original),
    after: textStats(output),
    lengthRatio: original.length === 0 ? 0 : output.length / original.length,
    numbers: checkNumbers(original, output, language),
    meaning: checkNegationsAndConditions(original, output, language),
    language: checkLanguage(output, language),
    format: formatProblems(output),
  };
}
