// Finds numbers in a simplified paragraph that its original does not have:
// a changed year, amount or date. Code can be sure about numbers, so such an
// answer is never shown: the model is asked once more, and after a second
// wrong answer the reader gets the original (simplify.ts).
//
// Stricter than the eval's checkNumbers (eval/checks.ts), which is a hint for
// a human reviewer. Here a false alarm costs a second request, or even a good
// answer, so the rules avoid the false alarms seen in the eval reports:
// - a number left out is not flagged (simplifying often drops detail);
// - a value written twice in the original and once in the output is fine;
// - small number words in the output ("twee dingen") are not checked, larger
//   ones are ("negenentwintig miljoen" for "93 miljoen");
// - number words in the original count ("vijftien" or "zeshonderd" in, "15" or
//   "600" out is fine);
// - a year that is in the original is flagged only when it seems to have
//   replaced another year (swappedYears);
// - "10.930" and "10930" are the same number (Dutch thousands separator);
// - digits glued to letters ("A1", "B2") are codes, not numbers.
// Number words, the word for "one" and the thousands separator are per page
// language (NUMBER_RULES); the examples above are Dutch.

import type { PageLanguage } from '../settings/schema';

const UNITS: Record<string, number> = { een: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9 };
const TEENS: Record<string, number> = {
  tien: 10, elf: 11, twaalf: 12, dertien: 13, veertien: 14, vijftien: 15, zestien: 16,
  zeventien: 17, achttien: 18, negentien: 19,
};
const TENS: Record<string, number> = {
  twintig: 20, dertig: 30, veertig: 40, vijftig: 50, zestig: 60, zeventig: 70, tachtig: 80, negentig: 90,
};

/** 1 to 99: "zes", "zestien", "zestig", "zesenzestig", "drieëntwintig". */
function belowHundred(word: string): number | null {
  const simple = UNITS[word] ?? TEENS[word] ?? TENS[word];
  if (simple !== undefined) return simple;
  // "zevenentwintig" = zeven + en + twintig; "drieëntwintig" = drie + ën + twintig.
  for (const [name, unit] of Object.entries(UNITS)) {
    if (!word.startsWith(name)) continue;
    const tens = TENS[word.slice(name.length).replace(/^[eë]n/, '')];
    if (tens !== undefined && /^[eë]n/.test(word.slice(name.length))) return unit + tens;
  }
  return null;
}

/** 1 to 999: "honderd", "zeshonderd", "honderdvijftig". */
function belowThousand(word: string): number | null {
  const at = word.indexOf('honderd');
  if (at < 0) return belowHundred(word);
  const before = word.slice(0, at);
  const after = word.slice(at + 'honderd'.length);
  const hundreds = before === '' ? 1 : UNITS[before];
  const rest = after === '' ? 0 : belowHundred(after);
  return hundreds === undefined || rest === null ? null : hundreds * 100 + rest;
}

/**
 * The value of a Dutch number word, up to 999 999 ("tweeduizendvijfhonderd"),
 * or null. "een" alone is left out on purpose: it is almost always the article "a".
 */
export function dutchNumberWord(word: string): number | null {
  if (word === 'een') return null;
  const at = word.indexOf('duizend');
  if (at < 0) return belowThousand(word);
  const before = word.slice(0, at);
  const after = word.slice(at + 'duizend'.length);
  const thousands = before === '' ? 1 : belowThousand(before);
  const rest = after === '' ? 0 : belowThousand(after);
  return thousands === null || rest === null ? null : thousands * 1000 + rest;
}

interface NumberRules {
  /** The value of a lower-case number word, or null. */
  numberWord: (word: string) => number | null;
  /** The word for "one" that is also the article "a": "een uur" may become "1 uur". */
  one: string;
  /** The thousands separator: "10.930" is 10930. */
  thousandsSeparator: string;
}

const NUMBER_RULES: Record<PageLanguage, NumberRules> = {
  nl: { numberWord: dutchNumberWord, one: 'een', thousandsSeparator: '.' },
  // Digits only for now: English number words come later, with tests of their
  // own. "10,930" is 10930; "10.5" stays ten and a half.
  en: { numberWord: () => null, one: 'one', thousandsSeparator: ',' },
};

const DIGITS = /(?<![\p{L}\p{N}])\d+(?:[.,:]\d+)*/gu;
const WORD = /\p{L}+/gu;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One spelling per value: "03:00" → "3.00", "10.930" → "10930". */
function normalize(raw: string, rules: NumberRules): string {
  let value = raw.replace(/:/g, '.');
  const separator = rules.thousandsSeparator;
  if (new RegExp(`^\\d{1,3}(?:${escapeRegExp(separator)}\\d{3})+$`).test(value)) value = value.split(separator).join('');
  return value.replace(/^0+(?=\d)/, '');
}

function digitNumbers(text: string, rules: NumberRules): string[] {
  return [...text.matchAll(DIGITS)].map((match) => normalize(match[0], rules));
}

/**
 * The number words of a text, with their place and value. "tweeduizend
 * vijfhonderd" is written as two words but is one number.
 */
function wordNumbers(text: string, rules: NumberRules): { at: number; raw: string; value: number }[] {
  const found: { at: number; raw: string; value: number }[] = [];
  for (const match of text.matchAll(WORD)) {
    const raw = match[0];
    const value = rules.numberWord(raw.toLowerCase());
    if (value === null) continue;
    const last = found.at(-1);
    const gap = last ? text.slice(last.at + last.raw.length, match.index) : '';
    if (last && /^\s+$/.test(gap) && last.value % 1000 === 0 && value < 1000) {
      last.raw += gap + raw;
      last.value += value;
    } else {
      found.push({ at: match.index, raw, value });
    }
  }
  return found;
}

/** Whether the original says "een uur" where the answer says "1 uur". */
function saysOneAs(original: string, afterOne: string, rules: NumberRules): boolean {
  const next = /^\s+(\p{L}+)/u.exec(afterOne)?.[1];
  return next !== undefined && new RegExp(`(?<!\\p{L})${rules.one}\\s+${next}(?!\\p{L})`, 'iu').test(original);
}

/**
 * Number words up to twelve are not checked: a simpler text often counts
 * ("twee dingen"). In 562 eval answers "twee" was the only false alarm.
 */
const LARGEST_COUNTING_WORD = 12;

/** Four digits: nearly always a year. */
const YEAR = /^\d{4}$/;

/** Numbers in `simplified`, in digits or words, that `original` does not have, in order of appearance. */
export function changedNumbers(original: string, simplified: string, language: PageLanguage): string[] {
  const rules = NUMBER_RULES[language];
  const digits = digitNumbers(original, rules);
  const known = new Set([...digits, ...wordNumbers(original, rules).map(({ value }) => String(value))]);
  // A word may say part of a number: "jaren tachtig" for 1980, "twintig over drie" for 15.20.
  // Of a year only the decade: 2029 must not excuse "negenentwintig miljoen".
  const parts = new Set(
    digits.flatMap((number) => (YEAR.test(number) ? [`${number.slice(2, 3)}0`] : number.split(/[.,]/))).map(Number),
  );
  const inDigits = [...simplified.matchAll(DIGITS)]
    .map((match) => ({ at: match.index, raw: match[0] }))
    .filter(({ at, raw }) => !known.has(normalize(raw, rules)) && !(raw === '1' && saysOneAs(original, simplified.slice(at + 1), rules)));
  const inWords = wordNumbers(simplified, rules).filter(
    ({ value }) => value > LARGEST_COUNTING_WORD && !known.has(String(value)) && !parts.has(value),
  );
  return [...new Set([...inDigits, ...inWords].sort((a, b) => a.at - b.at).map(({ raw }) => raw))];
}

/**
 * Years that took the place of another year of the same paragraph: "een storm
 * uit 1937" became "een storm uit 1934", and 1934 is in the original too. One
 * year is gone while another is there more often. Years only: shorter numbers
 * are often repeated when a long sentence is split.
 */
function swappedYears(original: string, simplified: string, rules: NumberRules): { missing: string[]; repeated: string[] } | null {
  const before = digitNumbers(original, rules).filter((number) => YEAR.test(number));
  const after = digitNumbers(simplified, rules).filter((number) => YEAR.test(number));
  const count = (years: string[], year: string) => years.filter((other) => other === year).length;
  const missing = [...new Set(before)].filter((year) => !after.includes(year));
  const repeated = [...new Set(after)].filter((year) => count(after, year) > count(before, year));
  return missing.length > 0 && repeated.length > 0 ? { missing, repeated } : null;
}

/** What is wrong with the numbers of a simplified paragraph, or null: "1935 is not in the paragraph". */
export function numberProblem(original: string, simplified: string, language: PageLanguage): string | null {
  const are = (numbers: string[]) => `${numbers.join(', ')} ${numbers.length === 1 ? 'is' : 'are'}`;
  const changed = changedNumbers(original, simplified, language);
  if (changed.length > 0) return `${are(changed)} not in the paragraph`;
  const swapped = swappedYears(original, simplified, NUMBER_RULES[language]);
  if (!swapped) return null;
  return `${are(swapped.missing)} missing and ${are(swapped.repeated)} there more often than in the paragraph`;
}
