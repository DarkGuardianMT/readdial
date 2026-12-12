// Text that Readability keeps but that is not part of the article: date and
// reading-time lines, the site's own calls to action, and the lists sites put
// after an article ("Lees ook", "Kijk ook", "Colofon"). Patterns come from a
// test on 16 real Dutch pages (reports/2026-12-11-real-sites.md). Dutch only,
// like the rest of the extraction for now. Pure module, unit-tested.

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

const MONTH = '(?:jan|feb|mrt|maart|apr|april|mei|jun|juni|jul|juli|aug|sep|sept|okt|nov|dec)\\p{L}*\\.?';
/** "11 dec 2026 om 14:21", "11 december 2026, 15:11", "vandaag, 16:30", "16:30 uur". */
const DATE_LINE = new RegExp(
  `^(?:(?:vandaag|gisteren|ma|di|wo|do|vr|za|zo)\\p{L}*[ ,]+)?(?:\\d{1,2} ${MONTH}(?: \\d{4})?[ ,]+)?(?:om )?\\d{1,2}[:.]\\d{2}(?: uur)?$`,
  'iu',
);
/** Meta lines that name when an article appeared or how long it takes to read. */
// No \b before "leestijd" and "laatste": sites glue them to the time ("13:45Leestijd 3 min").
const META_LINE = /(?<![a-z])leestijd\b|\bminuten? (?:lezen|leestijd)\b|(?<![a-z])laatste update\b|^(?:gepubliceerd|bijgewerkt|aangepast|geplaatst)\b/i;
/** The site asking for something: tips, messages, logging in, the app, its own podcasts and videos. */
const CALL_TO_ACTION =
  /^(?:luister|kijk|bekijk)\b.{0,20}\bhieronder\b|\bcookie(?:voorkeuren|keuze|instellingen)\b|^blijf (?:altijd )?op de hoogte\b|\bmeldingen (?:krijgen|ontvangen|aanzetten)\b|\bal onze podcasts\b|\bopmerking over dit artikel\b|\bwhatsapp ons\b|\btip (?:voor|over|aan) (?:de|onze|het)\b|\bstuur (?:ons )?(?:een )?(?:bericht|tip|mail)\b|\bin te loggen\b|\blog in of\b|\bmaak .{0,30}account aan\b|\bdownload (?:de|onze) app\b|\bvolg ons op\b|\bmeld je (?:nu )?aan voor (?:de|onze) nieuwsbrie(?:f|ven)\b/i;
/** Video lengths in lists of videos: "1 minuut en 12 seconden". */
const DURATION = /^\d+ (?:minuut|minuten|seconde|seconden)(?: en \d+ (?:seconde|seconden))?$/i;
/** A reference line from a list of sources (Wikipedia: "↑ ..."). */
const REFERENCE = /^[↑^]\s/;

/** A paragraph that belongs to the page, not to the article. */
export function isBoilerplate(text: string): boolean {
  if (REFERENCE.test(text) || DURATION.test(text)) return true;
  const words = wordCount(text);
  if (words <= 12 && (DATE_LINE.test(text) || META_LINE.test(text))) return true;
  return words <= 40 && CALL_TO_ACTION.test(text);
}

/** Starts a list of other articles, videos or credits. */
const LIST_START =
  /^(?:lees (?:ook|meer)|kijk ook|luister ook|bekijk ook|meer (?:over dit onderwerp|nieuws|video's)|gerelateerde artikelen|geselecteerd door de redactie|colofon)\b/i;

export function startsSiteList(text: string): boolean {
  return wordCount(text) <= 20 && LIST_START.test(text);
}

/** A line in such a list: a title or a name, short and without a full stop at the end. */
export function isListLine(text: string): boolean {
  return wordCount(text) < 15 && !/[.!?]["”’']?$/.test(text.trim());
}
