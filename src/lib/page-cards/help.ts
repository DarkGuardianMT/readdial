// Phrase help as the card on the page shows it, from the phrases found for its
// text. Used by the side panel (usePageCards) and, without the panel, by the
// background script (background-cards.ts).

import type { LocatedPhrase } from '../phrases/analyze';
import { phraseLabel, sentenceSpanAt } from '../phrases/locate';
import type { TranslationState } from '../translate/chrome-translator';
import type { CardHelp } from './protocol';
import { uiText } from '../i18n';

/** The phrases found for a text so far, and whether more are on their way. */
export type CardPhrases =
  | { status: 'loading'; phrases: LocatedPhrase[] }
  | { status: 'done'; phrases: LocatedPhrase[] }
  | { status: 'error'; phrases: LocatedPhrase[]; message: string };

/** The word the reader clicked: where, which, and whether a lookup named it. */
export interface CardWordClick {
  offset: number;
  word: string;
  asked: boolean;
}

export function phraseIndexAt(phrases: { spans: { start: number; end: number }[] }[], offset: number): number {
  return phrases.findIndex((phrase) => phrase.spans.some((span) => offset >= span.start && offset < span.end));
}

/** Phrase help for the card. Pure, so it is unit-tested. */
export function cardHelp(
  text: string,
  state: CardPhrases | undefined,
  click: CardWordClick | null,
  helpLanguage: string,
  translation: TranslationState | undefined,
): CardHelp {
  const phrases = state?.phrases ?? [];
  const help: CardHelp = {
    helpLanguage,
    phrases: phrases.map((phrase) => phrase.spans.map(({ start, end }) => ({ start, end }))),
    active: null,
    looking: state?.status === 'loading',
  };
  if (state?.status === 'error') help.message = state.message;
  if (!click) return help;

  const active = phraseIndexAt(phrases, click.offset);
  const phrase = phrases[active];
  const range = sentenceSpanAt(text, phrase?.spans[0]?.start ?? click.offset);
  if (range) help.sentenceRange = range;
  if (phrase) {
    help.active = active;
    help.details = {
      words: phraseLabel(text, phrase.spans),
      ...(phrase.lemma ? { lemma: phrase.lemma } : {}),
      meaning: phrase.meaning,
      ...(phrase.explanation ? { explanation: phrase.explanation } : {}),
    };
  } else if (state?.status === 'done' && click.asked) {
    help.message = uiText().phrase.notFound(click.word);
  }
  if (translation?.status === 'done') help.sentence = { text: translation.text };
  else if (translation) help.sentence = { progress: describeTranslation(translation) };
  return help;
}

function describeTranslation(state: Exclude<TranslationState, { status: 'done' }>): string {
  switch (state.status) {
    case 'preparing':
      return state.progress === undefined
        ? uiText().phrase.translatorReady
        : uiText().phrase.downloadingLanguages(Math.round(state.progress * 100));
    case 'translating':
      return uiText().phrase.translatingSentence;
    case 'error':
      return uiText().phrase.translateFailedShort;
  }
}

/**
 * Help for a word the reader clicked in the original paragraph on the page:
 * the card keeps its own text and underlines (`card`), and shows the meaning,
 * message and sentence of the click in the original text (`clicked`, from
 * cardHelp on that text), whose places go along to shade them on the page.
 */
export function originalWordHelp(card: CardHelp, clicked: CardHelp): CardHelp {
  const spans = clicked.active === null ? null : (clicked.phrases[clicked.active] ?? null);
  const help: CardHelp = {
    helpLanguage: card.helpLanguage,
    phrases: card.phrases,
    active: null,
    looking: clicked.looking,
    original: { spans, ...(clicked.sentenceRange ? { sentenceRange: clicked.sentenceRange } : {}) },
  };
  if (clicked.details) help.details = clicked.details;
  if (clicked.message) help.message = clicked.message;
  if (clicked.sentence) help.sentence = clicked.sentence;
  return help;
}
