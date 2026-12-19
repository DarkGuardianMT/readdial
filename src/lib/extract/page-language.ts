// Which language a page is simplified in. The reader picks the languages they
// read (Settings); each page is simplified in the one its words are in. When
// the words do not tell (a short or mixed text), the page's own language label
// decides, and without one the first language the reader reads.
// Pure module, unit-tested.

import { isPageLanguage, type PageLanguage, type TargetLanguage } from '../settings/schema';
import { guessLanguage, type GuessedLanguage } from './language';

export interface PageLanguageChoice {
  /** The language the prompts and checks use for this text. */
  language: PageLanguage;
  /**
   * The language the text clearly is in, when the reader does not read it:
   * nothing is simplified until they ask for it anyway. Null otherwise.
   */
  other: GuessedLanguage | null;
  /** The words told the language; false when the label or the first reading language decided. */
  sure: boolean;
}

/** The language part of a page's label ("en-GB" → "en"), lower case; "" without one. */
export function labelLanguage(label: string): string {
  return label.trim().toLowerCase().split(/[-_]/)[0] ?? '';
}

/**
 * The language to simplify `text` in. `label` is the page's own language
 * label (`<html lang>`), or "" for a pasted text; `reading` is never empty.
 */
export function choosePageLanguage(
  text: string,
  label: string,
  reading: readonly TargetLanguage[],
): PageLanguageChoice {
  const first = reading[0] ?? 'nl';
  const guess = guessLanguage(text)?.language ?? null;
  if (guess !== null) {
    if ((reading as readonly string[]).includes(guess)) return { language: guess as TargetLanguage, other: null, sure: true };
    // Asked for anyway, a language the prompts know is simplified as itself.
    return { language: isPageLanguage(guess) ? guess : first, other: guess, sure: true };
  }
  const labelled = labelLanguage(label);
  const match = reading.find((code) => code === labelled);
  return { language: match ?? first, other: null, sure: false };
}

/**
 * A text picked on the page: its own words decide when they are clear, else
 * it is in the language of the page around it.
 */
export function pickedTextLanguage(
  text: string,
  pageLanguage: PageLanguage,
  reading: readonly TargetLanguage[],
): PageLanguageChoice {
  const guess = guessLanguage(text)?.language ?? null;
  if (guess === null) return { language: pageLanguage, other: null, sure: false };
  return choosePageLanguage(text, '', reading);
}
