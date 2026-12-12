// A link that opens the Google Translate website with a sentence or a
// paragraph filled in. Nothing is sent until the reader clicks it; then the
// text goes to Google in a new tab, as if they had pasted it there. ReadDial
// itself never calls Google Translate (its unofficial endpoints are not for
// apps), and it does not show Google's logo (that needs Google's permission).

/** Google Translate's text box takes at most 5000 characters. */
export const GOOGLE_TRANSLATE_MAX_CHARS = 5000;

/** Tells the reader what the link does before they click it. */
export const GOOGLE_TRANSLATE_TITLE = 'Opens Google Translate in a new tab. The text goes to Google.';

/** The language part of a tag ("nl-NL" → "nl"), or "auto" when there is none. */
function languageCode(tag: string | undefined): string {
  const code = tag?.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return /^[a-z]{2,3}$/.test(code) ? code : 'auto';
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
