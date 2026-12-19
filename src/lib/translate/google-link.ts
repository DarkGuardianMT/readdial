// A link that opens the Google Translate website with a sentence or a
// paragraph filled in. Nothing is sent until the reader clicks it; then the
// text goes to Google in a new tab, as if they had pasted it there. The text is
// part of the address, so it can also stay in the browser's history. ReadDial
// itself never calls Google Translate (its unofficial endpoints are not for
// apps), and it does not show Google's logo (that needs Google's permission).

import { uiText, type UiText } from '@/lib/i18n';

/** Google Translate's text box takes at most 5000 characters. */
export const GOOGLE_TRANSLATE_MAX_CHARS = 5000;


/** The language part of a tag ("nl-NL" → "nl"), or "auto" when there is none. */
function languageCode(tag: string | undefined): string {
  const code = tag?.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return /^[a-z]{2,3}$/.test(code) ? code : 'auto';
}

/**
 * Whether a link from `from` into `to` translates anything: not for an English
 * page with help in English. An unknown source language ("auto") may.
 */
export function translatesTo(from: string | undefined, to: string): boolean {
  return languageCode(from) !== languageCode(to);
}

/** Cut at the last space before the limit, so no word is cut in half. */
function fit(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.lastIndexOf(' ', max);
  return clean.slice(0, cut > 0 ? cut : max);
}

/** The Google Translate address for `text`, from language `from` into `to`. */
export function googleTranslateUrl(text: string, from: string | undefined, to: string): string {
  const url = new URL('https://translate.google.com/');
  url.searchParams.set('sl', languageCode(from));
  url.searchParams.set('tl', languageCode(to));
  url.searchParams.set('text', fit(text, GOOGLE_TRANSLATE_MAX_CHARS));
  url.searchParams.set('op', 'translate');
  return url.toString();
}

/** Tells the reader what the link does before they click it. */
export function googleTranslateTitle(text: string, t: UiText = uiText()): string {
  const whole = text.replace(/\s+/g, ' ').trim();
  return whole.length > GOOGLE_TRANSLATE_MAX_CHARS
    ? `${t.google.linkTitle}${t.google.linkTooLong(GOOGLE_TRANSLATE_MAX_CHARS)}`
    : t.google.linkTitle;
}
