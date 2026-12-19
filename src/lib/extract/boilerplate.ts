// Text that Readability keeps but that is not part of the article: date and
// reading-time lines, the site's own calls to action, and the lists sites put
// after an article ("Lees ook", "Kijk ook", "Colofon"). The Dutch patterns
// come from a test on 16 real Dutch pages (reports/2026-12-11-real-sites.md).
// The English ones (2026-12-18) follow the date lines of common English news
// and government sites (BBC, Guardian, GOV.UK, AP, Reuters); they were tried
// on 25 English pages on 2026-12-19 (reports/2026-12-19-ingilizce-gercek-siteler.md).
// The patterns are per page language, but all of them apply to every page:
// its paragraphs are cleaned before its language is known. Pure module,
// unit-tested.

import type { PageLanguage } from '../settings/schema';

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
  /** The site asking for money or attention in a longer box (up to APPEAL_WORDS). */
  appeal?: RegExp;
}

/** Appeals are longer than calls to action, and say so plainly. */
const APPEAL_WORDS = 80;

const DUTCH_MONTH = '(?:jan|feb|mrt|maart|apr|april|mei|jun|juni|jul|juli|aug|sep|sept|okt|nov|dec)\\p{L}*\\.?';

const ENGLISH_MONTH =
  '(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\\.?';
const ENGLISH_DAY = '(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday)?';

const PATTERNS: Record<PageLanguage, BoilerplatePatterns> = {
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
      /^(?:lees (?:ook|meer)|kijk ook|luister ook|bekijk ook|meer (?:over dit onderwerp|nieuws|video's)|gerelateerde artikelen|geselecteerd door de redactie|colofon)\b|^(?:zie ook|externe links?|bronnen(?:,? noten en\/of referenties)?|noten|referenties|literatuur|voetnoten)\s*:?\s*$/i,
  },
  en: {
    // "2 hours ago", "18 December 2026", "Dec 18, 2026", "18/12/2026",
    // "10.15 GMT", "3:15 PM GMT+1", "Thu", "yesterday".
    time: new RegExp(
      [
        alone('(?:(?:\\d+|a|an|one|a few|few|several) )?(?:secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?) ago'),
        `(?<![\\p{L}\\p{N}])\\d{1,2}(?:st|nd|rd|th)? ${ENGLISH_MONTH}(?:,? \\d{4})?(?![\\p{L}\\p{N}])`,
        `(?<![\\p{L}\\p{N}])${ENGLISH_MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?(?![\\p{L}\\p{N}])`,
        alone('\\d{1,2}[-/]\\d{1,2}[-/](?:\\d{4}|\\d{2})|\\d{4}-\\d{2}-\\d{2}'),
        // Sites glue a time to the next word ("6:25pmSat 19 Dec").
        `(?<![\\p{L}\\p{N}])\\d{1,2}(?:[:.]\\d{2})? ?(?:am|pm|a\\.m\\.|p\\.m\\.)(?![\\p{Ll}\\p{N}])`,
        alone('\\d{1,2}[:.]\\d{2}'),
        alone('(?:gmt|bst|utc|cet|cest|et|est|edt|pt|pst|pdt)(?:[+-]\\d{1,2})?'),
        alone('just now|today|yesterday'),
        alone(ENGLISH_DAY),
      ].join('|'),
      'giu',
    ),
    // "Updated", "Last modified on", "First published on", "Published", "see all updates".
    timeLabel: new RegExp(
      alone('updated|last updated|last modified|modified|first published|published|posted|see all updates|on|at'),
      'giu',
    ),
    metaLine: /\b\d+[- ]min(?:ute)?s? read\b|\breading time\b|^(?:published|updated|last updated|first published|posted)\b/i,
    callToAction:
      /\b(?:sign up|subscribe) (?:to|for) (?:our|the) (?:\w+ )?newsletters?\b|\bfollow us on\b|\bdownload (?:our|the) app\b|\bcookie (?:settings|preferences)\b|\bsend us (?:a|your) (?:tip|story)\b|\bget in touch with (?:our|the) (?:newsroom|news team)\b|\b(?:log|sign) in or (?:register|create an account|sign up)\b|\bturn on (?:notifications|alerts)\b|\bfavou?rite source on google\b|\barticles in your google search results\b|\bmake a donation\b/i,
    // DutchNews: "We could not provide the Dutch News service … without the generous support of our readers."
    appeal: /\byour donations? (?:allow|help|keep|make)s? us\b|\bgenerous support of our readers\b|\bsupport (?:our|independent) journalism\b/i,
    // "2 minutes 35 seconds", "1 min".
    duration: /^\d+ (?:mins?|minutes?|secs?|seconds?)(?:,? (?:and )?\d+ (?:secs?|seconds?))?$/i,
    // A whole line: "Related", "Most read", "More on this story", "Read more:".
    // "Read more about …" with a full sentence is not a list.
    listStart:
      /^(?:read more|read next|see also|related(?: (?:articles|stories|content|topics|links|reading))?|more on this (?:story|topic)|more from [^.!?]{1,30}|you (?:may|might) also like|further reading|external links?|references|notes|bibliography|sources|recommended(?: for you| stories| reading)?|most (?:read|popular|viewed)|top stories)\s*:?\s*$/i,
  },
};

const ALL_PATTERNS = Object.values(PATTERNS);

/** A reference line from a list of sources (Wikipedia: "↑ ..."). */
const REFERENCE = /^[↑^]\s/;

/** A line that only says when the article appeared or changed: nothing is left without the times and their labels. */
function isTimeLine(text: string, patterns: BoilerplatePatterns): boolean {
  // Sites glue a repeated date to the time before it ("6:25pmSat 19 Dec 2026").
  const spaced = text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  const rest = spaced.replace(patterns.time, ' ');
  return rest !== spaced && !/[\p{L}\p{N}]/u.test(rest.replace(patterns.timeLabel, ' '));
}

/** A paragraph that belongs to the page, not to the article. */
export function isBoilerplate(text: string): boolean {
  if (REFERENCE.test(text) || ALL_PATTERNS.some((patterns) => patterns.duration.test(text))) return true;
  const words = wordCount(text);
  if (words <= 12 && ALL_PATTERNS.some((patterns) => isTimeLine(text, patterns) || patterns.metaLine.test(text))) return true;
  if (words <= 40 && ALL_PATTERNS.some((patterns) => patterns.callToAction.test(text))) return true;
  return words <= APPEAL_WORDS && ALL_PATTERNS.some((patterns) => patterns.appeal?.test(text) === true);
}

export function startsSiteList(text: string): boolean {
  return wordCount(text) <= 20 && ALL_PATTERNS.some((patterns) => patterns.listStart.test(text));
}

/** A line in such a list: a title or a name, short and without a full stop at the end. */
export function isListLine(text: string): boolean {
  return wordCount(text) < 15 && !/[.!?]["”’']?$/.test(text.trim());
}
