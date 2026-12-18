// Text that Readability keeps but that is not part of the article: date and
// reading-time lines, the site's own calls to action, and the lists sites put
// after an article ("Lees ook", "Kijk ook", "Colofon"). The Dutch patterns
// come from a test on 16 real Dutch pages (reports/2026-12-11-real-sites.md).
// The patterns are per page language, but all of them apply to every page:
// its paragraphs are cleaned before its language is known. Pure module,
// unit-tested.

import type { TargetLanguage } from '../settings/schema';

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** A word on its own; \b does not know letters like "ë" and "ü". */
const alone = (words: string) => `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;

interface BoilerplatePatterns {
  /** Anything that says when. Global: used to remove every time from a line. */
  time: RegExp;
  /** The words sites put around a time. Global, like `time`. */
  timeLabel: RegExp;
  /** Meta lines that name when an article appeared or how long it takes to read. */
  metaLine: RegExp;
  /** The site asking for something: tips, messages, logging in, the app, its own podcasts and videos. */
  callToAction: RegExp;
  /** Video lengths in lists of videos. */
  duration: RegExp;
  /** Starts a list of other articles, videos or credits. */
  listStart: RegExp;
}

const DUTCH_MONTH = '(?:jan|feb|mrt|maart|apr|april|mei|jun|juni|jul|juli|aug|sep|sept|okt|nov|dec)\\p{L}*\\.?';

const PATTERNS: Record<TargetLanguage, BoilerplatePatterns> = {
  nl: {
    // "1 uur geleden", "11 dec 2026", "16-12-2026", "14:21 uur", "vandaag", "ma".
    time: new RegExp(
      [
        alone('(?:(?:\\d+|een|één|enkele|(?:een )?paar|ruim|half) )*(?:sec|seconden?|min|minuut|minuten|uur|uren|dag|dagen|week|weken|maand|maanden|jaar) geleden'),
        `(?<![\\p{L}\\p{N}])\\d{1,2} ${DUTCH_MONTH}(?: \\d{4})?`,
        alone('\\d{1,2}[-/]\\d{1,2}[-/](?:\\d{4}|\\d{2})'),
        alone('\\d{1,2}[:.]\\d{2}(?: uur)?'),
        alone('zojuist|zonet|vandaag|gisteren|eergisteren'),
        alone('(?:maan|dins|woens|donder|vrij|zater|zon)dag|ma|di|wo|do|vr|za|zo'),
      ].join('|'),
      'giu',
    ),
    // "Update:", "Laatst bijgewerkt op", "Gepubliceerd".
    timeLabel: new RegExp(
      alone('update|updated|ge-?[uü]pdatet?|bijgewerkt|gewijzigd|aangepast|gepubliceerd|geplaatst|laatste?|voor het laatst|op|om'),
      'giu',
    ),
    // No \b before "leestijd" and "laatste": sites glue them to the time ("13:45Leestijd 3 min").
    metaLine: /(?<![a-z])leestijd\b|\bminuten? (?:lezen|leestijd)\b|(?<![a-z])laatste update\b|^(?:gepubliceerd|bijgewerkt|aangepast|geplaatst)\b/i,
    callToAction:
      /^(?:luister|kijk|bekijk)\b.{0,20}\bhieronder\b|\bcookie(?:voorkeuren|keuze|instellingen)\b|^blijf (?:altijd )?op de hoogte\b|\bmeldingen (?:krijgen|ontvangen|aanzetten)\b|\bal onze podcasts\b|\bopmerking over dit artikel\b|\bwhatsapp ons\b|\btip (?:voor|over|aan) (?:de|onze|het)\b|\bstuur (?:ons )?(?:een )?(?:bericht|tip|mail)\b|\bin te loggen\b|\blog in of\b|\bmaak .{0,30}account aan\b|\bdownload (?:de|onze) app\b|\bvolg ons op\b|\bmeld je (?:nu )?aan voor (?:de|onze) nieuwsbrie(?:f|ven)\b/i,
    // "1 minuut en 12 seconden".
    duration: /^\d+ (?:minuut|minuten|seconde|seconden)(?: en \d+ (?:seconde|seconden))?$/i,
    listStart:
      /^(?:lees (?:ook|meer)|kijk ook|luister ook|bekijk ook|meer (?:over dit onderwerp|nieuws|video's)|gerelateerde artikelen|geselecteerd door de redactie|colofon)\b/i,
  },
};

const ALL_PATTERNS = Object.values(PATTERNS);

/** A reference line from a list of sources (Wikipedia: "↑ ..."). */
const REFERENCE = /^[↑^]\s/;

/** A line that only says when the article appeared or changed: nothing is left without the times and their labels. */
function isTimeLine(text: string, patterns: BoilerplatePatterns): boolean {
  const rest = text.replace(patterns.time, ' ');
  return rest !== text && !/[\p{L}\p{N}]/u.test(rest.replace(patterns.timeLabel, ' '));
}

/** A paragraph that belongs to the page, not to the article. */
export function isBoilerplate(text: string): boolean {
  if (REFERENCE.test(text) || ALL_PATTERNS.some((patterns) => patterns.duration.test(text))) return true;
  const words = wordCount(text);
  if (words <= 12 && ALL_PATTERNS.some((patterns) => isTimeLine(text, patterns) || patterns.metaLine.test(text))) return true;
  return words <= 40 && ALL_PATTERNS.some((patterns) => patterns.callToAction.test(text));
}

export function startsSiteList(text: string): boolean {
  return wordCount(text) <= 20 && ALL_PATTERNS.some((patterns) => patterns.listStart.test(text));
}

/** A line in such a list: a title or a name, short and without a full stop at the end. */
export function isListLine(text: string): boolean {
  return wordCount(text) < 15 && !/[.!?]["”’']?$/.test(text.trim());
}
