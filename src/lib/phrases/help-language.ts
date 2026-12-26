// Whether phrase help came back in the reader's own language. GPT-6 Luna
// sometimes explained a Dutch phrase in Dutch to a Turkish reader, and once
// in Hindi and once in Vietnamese (reports/2026-12-26-chatgpt-plani-olcumu.md).
// An explanation is too short for guessLanguage, so this only looks for clear
// signs of another language and stays silent when in doubt: in 449
// recorded explanations it found all 9 wrong ones and no right one.
// Pure module, unit-tested.

import { FUNCTION_WORDS } from '../extract/language';
import type { HelpLanguage } from '../settings/schema';

/** Dutch or English small words that are also Turkish words. */
const TURKISH_TOO = new Set(['de', 'en', 'in', 'on', 'an', 'at', 'her', 'dan', 'ben', 'o']);

/** Fewer words than this say too little. */
const MIN_WORDS = 4;
/** This share of the words has to be another language's small words… */
const MIN_SHARE = 0.25;
/** …or this share, in a text for a Turkish reader without a single Turkish letter. */
const MIN_SHARE_PLAIN = 0.15;
/** This share of the letters is from an alphabet that neither help language uses. */
const MIN_OTHER_LETTERS = 0.1;

/** Texts quoted from the page are in the page's language on purpose. */
const QUOTED = /"[^"]*"|“[^”]*”|„[^”]*”|‘[^’]*’|«[^»]*»/g;

/** True when the explanation is clearly not in the help language. */
export function inOtherLanguage(explanation: string, help: HelpLanguage): boolean {
  const text = explanation.replace(QUOTED, ' ').toLowerCase();
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.filter((letter) => !/[a-zà-ÿığş]/.test(letter)).length >= Math.max(3, letters.length * MIN_OTHER_LETTERS)) return true;

  const words = text.match(/\p{L}+/gu) ?? [];
  if (words.length < MIN_WORDS) return false;
  const foreign = words.filter((word) =>
    help === 'tr'
      ? !TURKISH_TOO.has(word) && (FUNCTION_WORDS.nl.has(word) || FUNCTION_WORDS.en.has(word))
      : FUNCTION_WORDS.nl.has(word) && !FUNCTION_WORDS.en.has(word),
  );
  const enough = help === 'tr' && !/[ığşçöü]/.test(text) ? MIN_SHARE_PLAIN : MIN_SHARE;
  return foreign.length / words.length >= enough;
}
