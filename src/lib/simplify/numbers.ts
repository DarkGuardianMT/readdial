// Finds numbers in a simplified paragraph that its original does not have:
// a changed year, amount or date. The panel shows a warning on such a
// paragraph so the reader checks the original.
//
// Stricter than the eval's checkNumbers (eval/checks.ts), which is a hint for
// a human reviewer. Here every warning is shown to the reader, so the rules
// avoid the false alarms seen in the eval reports:
// - a number left out is not flagged (simplifying often drops detail);
// - a value written twice in the original and once in the output is fine;
// - number words in the output ("twee dingen") are not checked, but number
//   words in the original count ("vijftien" or "zeshonderd" in, "15" or
//   "600" out is fine);
// - "10.930" and "10930" are the same number (Dutch thousands separator);
// - digits glued to letters ("A1", "B2") are codes, not numbers.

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

const DIGITS = /(?<![\p{L}\p{N}])\d+(?:[.,:]\d+)*/gu;
const WORD = /\p{L}+/gu;

/** One spelling per value: "03:00" → "3.00", "10.930" → "10930". */
function normalize(raw: string): string {
  let value = raw.replace(/:/g, '.');
  if (/^\d{1,3}(?:\.\d{3})+$/.test(value)) value = value.replace(/\./g, '');
  return value.replace(/^0+(?=\d)/, '');
}

function digitNumbers(text: string): string[] {
  return [...text.matchAll(DIGITS)].map((match) => normalize(match[0]));
}

function wordNumbers(text: string): string[] {
  const found: string[] = [];
  for (const [word] of text.toLowerCase().matchAll(WORD)) {
    const value = dutchNumberWord(word);
    if (value !== null) found.push(String(value));
  }
  return found;
}

/** Numbers written in digits in `simplified` that `original` does not have, in order of appearance. */
export function changedNumbers(original: string, simplified: string): string[] {
  const known = new Set([...digitNumbers(original), ...wordNumbers(original)]);
  const changed: string[] = [];
  for (const [raw] of simplified.matchAll(DIGITS)) {
    if (!known.has(normalize(raw)) && !changed.includes(raw)) changed.push(raw);
  }
  return changed;
}
