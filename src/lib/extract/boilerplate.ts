// Text that Readability keeps but that is not part of the article: date and
// reading-time lines, the site's own calls to action, and the lists sites put
// after an article ("Lees ook", "Kijk ook", "Colofon"). Patterns come from a
// test on 16 real Dutch pages (reports/2026-12-11-real-sites.md). Dutch only,
// like the rest of the extraction for now. Pure module, unit-tested.

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

const MONTH = '(?:jan|feb|mrt|maart|apr|april|mei|jun|juni|jul|juli|aug|sep|sept|okt|nov|dec)\\p{L}*\\.?';
/** A word on its own; \b does not know letters like "ë" and "ü". */
const alone = (words: string) => `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;
/** Anything that says when: "1 uur geleden", "11 dec 2026", "16-12-2026", "14:21 uur", "vandaag", "ma". */
const TIME = new RegExp(
  [
    alone('(?:(?:\\d+|een|één|enkele|(?:een )?paar|ruim|half) )*(?:sec|seconden?|min|minuut|minuten|uur|uren|dag|dagen|week|weken|maand|maanden|jaar) geleden'),
    `(?<![\\p{L}\\p{N}])\\d{1,2} ${MONTH}(?: \\d{4})?`,
    alone('\\d{1,2}[-/]\\d{1,2}[-/](?:\\d{4}|\\d{2})'),
    alone('\\d{1,2}[:.]\\d{2}(?: uur)?'),
    alone('zojuist|zonet|vandaag|gisteren|eergisteren'),
    alone('(?:maan|dins|woens|donder|vrij|zater|zon)dag|ma|di|wo|do|vr|za|zo'),
  ].join('|'),
  'giu',
);
/** The words sites put around a time: "Update:", "Laatst bijgewerkt op", "Gepubliceerd". */
const TIME_LABEL = new RegExp(
  alone('update|updated|ge-?[uü]pdatet?|bijgewerkt|gewijzigd|aangepast|gepubliceerd|geplaatst|laatste?|voor het laatst|op|om'),
  'giu',
);

/** A line that only says when the article appeared or changed: nothing is left without the times and their labels. */
function isTimeLine(text: string): boolean {
  const rest = text.replace(TIME, ' ');
  return rest !== text && !/[\p{L}\p{N}]/u.test(rest.replace(TIME_LABEL, ' '));
}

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
  if (words <= 12 && (isTimeLine(text) || META_LINE.test(text))) return true;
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
