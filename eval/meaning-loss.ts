// Did the simplified paragraph lose a word that carries meaning: a negation
// ("niet", "geen"), a condition ("als u …", "tenzij") or uncertainty
// ("misschien", "zou")? Then "rents will not rise" may now read "rents will
// rise". Counting words cannot see every change of meaning, so no alarm is
// no guarantee; it catches the common, dangerous kind.
// Measured on 261 eval answers (reports/2026-12-12-meaning-check-precision.md):
// 37 alarms, 13 of them false; the plain count of the eval script gave 90
// alarms, 69 false. The word lists were chosen on that data, so the numbers
// are optimistic until a new test set confirms them.
// Used by the eval reports only: in the reader, a retry and a warning built on
// it were tried and dropped (2026-12-12), because simplifying, above all at A2,
// means rewriting conjunctions, and a word count cannot tell a safe rewrite
// ("als u werkt, …" → "Werkt u? Dan …") from a lost one often enough.
// The measured lists are Dutch; English has simpler lists of its own
// (lostMeaningEnglish), not measured yet. Pure module, unit-tested.

export type MeaningKind = 'negation' | 'condition' | 'uncertainty';

export interface MeaningLoss {
  kind: MeaningKind;
  /** The words of the original that are missing; empty for a condition without one ("Wordt …, dan …"). */
  words: string[];
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const words = (text: string): string[] => text.match(WORD) ?? [];
const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

const NEGATIONS = new Set([
  'niet', 'geen', 'nooit', 'niemand', 'niets', 'nergens', 'noch',
  // Negations inside one word, which a simpler text often writes as "niet …".
  'onwenselijk', 'onvoldoende', 'onjuist', 'ongeldig', 'onmogelijk', 'ongeacht', 'zonder',
]);
/** Strong negations: "nooit" becoming "niet" weakens the sentence, though the count stays the same. */
const STRONG_NEGATIONS = new Set(['nooit', 'niemand', 'niets', 'nergens']);
const CONDITIONS = new Set(['als', 'tenzij', 'indien', 'mits', 'zolang', 'ingeval', 'wanneer']);
const UNCERTAINTY = new Set([
  'misschien', 'mogelijk', 'mogelijke', 'wellicht', 'eventueel', 'zou', 'zouden',
  'dreigen', 'dreigt', 'vermoed', 'vermoedelijk', 'waarschijnlijk', 'soms',
]);
// "kan", "mag" and "kunnen" are left out on purpose: simpler Dutch drops them
// without changing the meaning ("kunnen benutten" → "gebruiken"), which gave
// 19 more false alarms in the measurement.

/** "als" is a condition before a subject ("als u werkt"), not in "als ouder" or "als een overstap". */
const SUBJECTS = new Set(['u', 'je', 'jij', 'we', 'wij', 'ze', 'zij', 'hij', 'het', 'dat', 'dit', 'er', 'men', 'iemand']);
/** First words that show a sentence does not start with a verb. */
const NOT_A_VERB = new Set([
  'daarom', 'toen', 'dan', 'daar', 'hier', 'nu', 'ook', 'zo', 'toch', 'maar', 'en', 'in', 'op', 'na', 'voor', 'met',
  'door', 'bij', 'tot', 'sinds', 'vanaf', 'per', 'de', 'het', 'een', 'dit', 'dat', 'deze', 'die', 'er', 'men', 'zij',
  'ze', 'hij', 'u', 'je', 'we', 'wij', 'al', 'eerst', 'verder', 'daarna', 'hierdoor', 'daardoor', 'hiermee', 'zonder',
  'tijdens',
]);

/** Word counts of one kind; "niet alleen … ook" and "zo veel mogelijk" do not count. */
function tally(text: string, kind: MeaningKind): Map<string, number> {
  let lower = text.toLowerCase();
  if (kind === 'negation') lower = lower.replace(/\bniet alleen\b(?=[\s\S]{0,200}\book\b)/g, '');
  if (kind === 'uncertainty') lower = lower.replace(/zo ?veel mogelijk|zo snel mogelijk|zo goed mogelijk/g, '');
  const list = words(lower);
  const counts = new Map<string, number>();
  const add = (word: string) => counts.set(word, (counts.get(word) ?? 0) + 1);
  list.forEach((word, i) => {
    if (kind === 'negation' && NEGATIONS.has(word)) add(word);
    if (kind === 'uncertainty' && UNCERTAINTY.has(word)) add(word);
    if (kind === 'condition') {
      if (word === 'als') {
        if (SUBJECTS.has(list[i + 1] ?? '')) add(word);
      } else if (CONDITIONS.has(word)) add(word);
    }
  });
  return counts;
}

/** Conditions without a condition word: "Wordt het minder, dan …" and "…? Dan …". */
function wordlessConditions(text: string): number {
  let count = (text.match(/\?\s+Dan\b/g) ?? []).length;
  for (const sentence of sentences(text)) {
    if (sentence.endsWith('?')) continue;
    const list = words(sentence);
    if (list.length < 4) continue;
    const first = list[0] ?? '';
    const second = (list[1] ?? '').toLowerCase();
    if (NOT_A_VERB.has(first.toLowerCase()) || !/^\p{Lu}/u.test(first)) continue;
    if (!SUBJECTS.has(second) && !['de', 'het', 'een', 'minder', 'meer'].includes(second)) continue;
    // A "dan" that does not follow a comparison ("meer dan", "groter dan").
    const thens = [...sentence.matchAll(/(\S+)\s+dan\b/giu)].filter(
      (match) => !/(er|meer|minder|anders),?$/i.test(match[1] ?? ''),
    );
    if (thens.length > 0) count++;
  }
  return count;
}

const total = (counts: Map<string, number>) => [...counts.values()].reduce((sum, n) => sum + n, 0);

/** The words whose count went down. */
function missing(before: Map<string, number>, after: Map<string, number>): string[] {
  return [...before].filter(([word, n]) => (after.get(word) ?? 0) < n).map(([word]) => word);
}

// English (2026-12-18): plain word lists, not measured for false alarms yet.
// "could" and "can" are left out: in English they are mostly about ability.
const EN_NEGATIONS = new Set(['not', 'no', 'never', 'nobody', 'nothing', 'none', 'nowhere', 'neither', 'nor', 'cannot', 'without', 'unable']);
const EN_STRONG_NEGATIONS = new Set(['never', 'nobody', 'nothing', 'none', 'nowhere']);
const EN_CONDITIONS = new Set(['if', 'unless', 'provided', 'providing']);
const EN_UNCERTAINTY = new Set([
  'may', 'might', 'perhaps', 'possibly', 'possible', 'probably', 'likely', 'unlikely', 'allegedly', 'reportedly',
  'apparently', 'expected', 'appears', 'seems',
]);

function tallyEnglish(text: string, kind: MeaningKind): Map<string, number> {
  let lower = text.toLowerCase().replace(/’/g, "'");
  if (kind === 'negation') lower = lower.replace(/\bnot only\b(?=[\s\S]{0,200}\balso\b)/g, '');
  const counts = new Map<string, number>();
  const add = (word: string) => counts.set(word, (counts.get(word) ?? 0) + 1);
  if (kind === 'condition') for (const _ of lower.matchAll(/\bas long as\b/g)) add('as long as');
  for (const word of words(lower)) {
    // "don't", "cannot" and "do not" are the same negation.
    if (kind === 'negation' && (EN_NEGATIONS.has(word) || word.endsWith("n't"))) add(word.endsWith("n't") || word === 'cannot' ? 'not' : word);
    if (kind === 'condition' && EN_CONDITIONS.has(word)) add(word);
    if (kind === 'uncertainty' && EN_UNCERTAINTY.has(word)) add(word);
  }
  return counts;
}

/**
 * What the simplified text lost, or [] when nothing was. Only losses count:
 * a simpler text that adds "niet" usually explains something.
 */
export function lostMeaning(original: string, simplified: string, language: 'nl' | 'en' = 'nl'): MeaningLoss[] {
  if (language === 'en') return lostMeaningEnglish(original, simplified);
  const losses: MeaningLoss[] = [];

  const negBefore = tally(original, 'negation');
  const negAfter = tally(simplified, 'negation');
  const strong = (counts: Map<string, number>) =>
    [...counts].filter(([word]) => STRONG_NEGATIONS.has(word)).reduce((sum, [, n]) => sum + n, 0);
  if (total(negAfter) < total(negBefore) || strong(negAfter) < strong(negBefore)) {
    losses.push({ kind: 'negation', words: missing(negBefore, negAfter) });
  }

  const condBefore = tally(original, 'condition');
  const condAfter = tally(simplified, 'condition');
  if (total(condAfter) + wordlessConditions(simplified) < total(condBefore) + wordlessConditions(original)) {
    losses.push({ kind: 'condition', words: missing(condBefore, condAfter) });
  }

  const unsureBefore = tally(original, 'uncertainty');
  const unsureAfter = tally(simplified, 'uncertainty');
  if (total(unsureAfter) < total(unsureBefore)) {
    losses.push({ kind: 'uncertainty', words: missing(unsureBefore, unsureAfter) });
  }
  return losses;
}

/** The English check: the same three kinds, plain word counts ("Is it …? Then …" counts as a condition). */
function lostMeaningEnglish(original: string, simplified: string): MeaningLoss[] {
  const losses: MeaningLoss[] = [];
  const questionThen = (text: string) => (text.match(/\?\s+Then\b/g) ?? []).length;
  const strong = (counts: Map<string, number>) =>
    [...counts].filter(([word]) => EN_STRONG_NEGATIONS.has(word)).reduce((sum, [, n]) => sum + n, 0);
  for (const kind of ['negation', 'condition', 'uncertainty'] as const) {
    const before = tallyEnglish(original, kind);
    const after = tallyEnglish(simplified, kind);
    const extraBefore = kind === 'condition' ? questionThen(original) : 0;
    const extraAfter = kind === 'condition' ? questionThen(simplified) : 0;
    const weaker = kind === 'negation' && strong(after) < strong(before);
    if (total(after) + extraAfter < total(before) + extraBefore || weaker) losses.push({ kind, words: missing(before, after) });
  }
  return losses;
}

const quoted = (word: string) => `“${word}”`;

/** "“niet”, “misschien” and a condition", for the report. */
export function describeLoss(losses: MeaningLoss[]): string {
  const parts = losses.flatMap((loss) =>
    loss.words.length > 0 ? loss.words.map(quoted) : [loss.kind === 'condition' ? 'a condition' : `a ${loss.kind}`],
  );
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
