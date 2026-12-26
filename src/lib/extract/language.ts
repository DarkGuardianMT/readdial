// Which language a text is in, from its most common short words. A page's own
// language label is often missing or wrong (an English page marked "nl", a
// Dutch one marked "en"), so ReadDial looks at the words themselves before it
// simplifies anything as Dutch. A few hundred words are plenty; short or mixed
// texts give no answer, and then nothing is held back.
// Pure module, unit-tested.

export type GuessedLanguage = 'nl' | 'en' | 'de' | 'fr';

// The most frequent words of each language. Words two languages share ("de",
// "in", "die", "is") count for both; the many that are unique decide.
export const FUNCTION_WORDS: Record<GuessedLanguage, ReadonlySet<string>> = {
  nl: new Set(
    'de het een en van in is dat op te niet voor met zijn er die ook als aan bij maar om dan nog wordt worden naar uit over door ze hij we je u kan heeft hebben zal deze dit wat geen meer werd'.split(' '),
  ),
  en: new Set(
    'the and of to a in is that for it with as was on be by are this have from or not at but which they an has were their will would been can more'.split(' '),
  ),
  de: new Set(
    'der die das und ist nicht ein eine zu den mit sich auf für von dem des im auch es wird sind werden nach bei aus wie oder einen kann noch'.split(' '),
  ),
  fr: new Set(
    'le la les et de des un une est en du que qui dans pour pas sur au avec ce il elle sont par plus ne se aux été cette'.split(' '),
  ),
};

/** Fewer words than this say too little. */
const MIN_WORDS = 20;
/** The winner must cover this share of the words… */
const MIN_SHARE = 0.12;
/** …and beat the second language by this much. */
const MIN_LEAD = 0.04;
/** Enough text to decide; more only costs time. */
const MAX_CHARS = 4000;

export interface LanguageGuess {
  language: GuessedLanguage;
  /** Share of the words that are this language's function words. */
  share: number;
}

/** The language of the text, or null when it is too short or not clear. */
export function guessLanguage(text: string): LanguageGuess | null {
  const words = (text.slice(0, MAX_CHARS).toLocaleLowerCase().match(/\p{L}+(?:['’]\p{L}+)*/gu) ?? []).map((word) =>
    word.replace(/’/g, "'"),
  );
  if (words.length < MIN_WORDS) return null;
  const shares = (Object.keys(FUNCTION_WORDS) as GuessedLanguage[])
    .map((language) => ({
      language,
      share: words.filter((word) => FUNCTION_WORDS[language].has(word)).length / words.length,
    }))
    .sort((a, b) => b.share - a.share);
  const [best, second] = shares;
  if (!best || best.share < MIN_SHARE) return null;
  if (second && best.share - second.share < MIN_LEAD) return null;
  return best;
}

const NAMES: Record<GuessedLanguage, string> = { nl: 'Dutch', en: 'English', de: 'German', fr: 'French' };

export function languageName(language: GuessedLanguage): string {
  return NAMES[language];
}

/**
 * The language the text clearly is in, when that is not the one being learned;
 * null when it is that language or it is not clear.
 */
export function otherLanguage(text: string, target: string): GuessedLanguage | null {
  const guess = guessLanguage(text);
  return guess && guess.language !== target ? guess.language : null;
}
