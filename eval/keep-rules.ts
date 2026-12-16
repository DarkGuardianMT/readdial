// Experiment (2026-12-16): keep the sentences that carry a rule exactly as they
// are, and let the model simplify only the rest of the paragraph. A small local
// model drops one of two joined conditions or turns "may" into "must"; it
// cannot do that to a sentence it never rewrites.
// This chooses which text takes the risk; it is not an alarm on the answer.
// Used by the eval page only (keep-run.ts): the reader does not do this unless
// the measurement shows that it helps.
// Dutch only. Pure module, unit-tested.

import { simplifyParagraph, type SimplifyOptions } from '../src/lib/simplify/simplify';
import type { ChatProvider } from '../src/lib/providers/types';
import { words } from './checks';

/** Why a sentence is kept. */
export type RuleKind =
  /** "als u …", "tenzij …", "Wordt …, dan …", "Heeft u …?" before "Dan …" */
  | 'condition'
  /** The "Dan …" sentence after such a question. */
  | 'result'
  /** "hoeft niet", "mag niet", "moet … geen" */
  | 'negated-duty'
  /** "maximaal", "vanaf 19 jaar", "minder dan 200 m²" in a rule */
  | 'limit'
  /** "elektriciteit die zij zelf niet gebruiken": says which ones are meant */
  | 'restriction'
  /** "Hiervoor moeten …", and the sentence it points back to */
  | 'requirement'
  /** "beoordeelt of u … kunt krijgen": not decided yet */
  | 'undecided';

export interface Sentence {
  text: string;
  /** Empty when the sentence may be simplified. */
  rules: RuleKind[];
}

const ABBREVIATION = /(?:^|[\s(])(?:\p{L}|dhr|mevr|mw|dr|drs|prof|mr|ir|ing|st|bijv|art|nr|ca|max|min|incl|excl|o\.a|m\.u\.v)\.$/iu;

/** Splits a paragraph into sentences; joined with spaces they are the paragraph again. */
export function splitSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  for (const piece of paragraph.trim().split(/(?<=[.!?]['"”’)]?)\s+(?=[‘'“"„(]?\p{Lu})/u)) {
    const last = sentences.length - 1;
    // "dr. Jansen" and "J. de Vries" do not end a sentence.
    if (last >= 0 && ABBREVIATION.test(sentences[last] ?? '')) sentences[last] += ` ${piece}`;
    else sentences.push(piece);
  }
  return sentences.filter(Boolean);
}

const SUBJECT = '(?:u|uw|je|jij|we|wij|ze|zij|hij|het|dat|dit|er|men|iemand)';
const CONDITION = [
  // "als" before a subject, not in "als ouder" or "als een overstap".
  new RegExp(`\\b(?:als|wanneer) ${SUBJECT}\\b`, 'i'),
  /^(?:Als|Wanneer) (?:de|een|deze|die)\b/,
  /\b(?:alleen|behalve|ook|zelfs) als\b/i,
  /\b(?:tenzij|indien|mits|zolang)\b/i,
  // "Wordt er weer ingecheckt, dan geldt dat als een overstap."
  /, dan\b/,
];
const NOT = /\b(?:niet(?! alleen\b)|geen|nooit|niemand|niets)\b/i;
const DUTY = /\b(?:hoeft|hoeven|mag|mogen|moet|moeten)\b/i;
const MODAL = /\b(?:hoeft|hoeven|mag|mogen|moet|moeten|kan|kunt|kunnen)\b/i;
const LIMIT_WORD = /\b(?:maximaal|minimaal|ten minste|ten hoogste|minstens|hoogstens|uiterlijk)\b|\b(?:vanaf|tot) \d+ jaar\b/i;
const LIMIT_NUMBER = /\b(?:minder|meer|jonger|ouder|lager|hoger|langer|korter)\b(?: \p{L}+)? dan (?:\p{L}+ )?\d/iu;
// No comma before "die": "leveranciers die …" are some of them, "leveranciers,
// die …" are all of them. After a preposition "die" only points ("in die tijd").
const RESTRICTION =
  /(?<=\p{L})(?<!\b(?:in|op|aan|bij|met|van|voor|door|uit|na|naar|over|om|en|of|maar|dat|is|zijn|was)) (?:die|waarin|waarvoor|waarmee)\b/iu;
const REQUIREMENT = /^(?:Hiervoor|Daarvoor)\b.*\bmoet(?:en)?\b/;
const UNDECIDED = new RegExp(
  `\\b(?:beoordeelt|bepaalt|beslist|bekijkt|controleert|onderzoekt|kijkt)\\b.*\\bof (?:${SUBJECT}|de|een)\\b`,
  'i',
);

function rulesIn(sentence: string): RuleKind[] {
  const rules: RuleKind[] = [];
  if (CONDITION.some((pattern) => pattern.test(sentence))) rules.push('condition');
  if (DUTY.test(sentence) && NOT.test(sentence)) rules.push('negated-duty');
  // "op meer dan 150 plaatsen" in a report of a flood is a fact, not a limit.
  if (LIMIT_WORD.test(sentence) || (LIMIT_NUMBER.test(sentence) && MODAL.test(sentence))) rules.push('limit');
  if (RESTRICTION.test(sentence) && (MODAL.test(sentence) || NOT.test(sentence))) rules.push('restriction');
  if (UNDECIDED.test(sentence)) rules.push('undecided');
  return rules;
}

/** The sentences of a paragraph, each with the rules it carries. */
export function markRules(paragraph: string): Sentence[] {
  const sentences = splitSentences(paragraph).map((text): Sentence => ({ text, rules: rulesIn(text) }));
  sentences.forEach((sentence, i) => {
    const previous = sentences[i - 1];
    if (!previous) return;
    // A question and its answer, a requirement and what it is for: keeping
    // only one of the two would leave the other without its condition.
    if (previous.text.endsWith('?') && /^Dan\b/.test(sentence.text)) {
      previous.rules.push('condition');
      sentence.rules.push('result');
    }
    if (REQUIREMENT.test(sentence.text)) {
      previous.rules.push('requirement');
      sentence.rules.push('requirement');
    }
  });
  return sentences;
}

/** A run of neighbouring sentences that are all kept, or all simplified. */
export interface Part {
  kept: boolean;
  original: string;
}

export function splitParts(paragraph: string): Part[] {
  const parts: Part[] = [];
  for (const { text, rules } of markRules(paragraph)) {
    const kept = rules.length > 0;
    const last = parts.at(-1);
    if (last && last.kept === kept) last.original += ` ${text}`;
    else parts.push({ kept, original: text });
  }
  return parts;
}

/** Which share of the words the model may still change, 0–1. */
export function openShare(paragraphs: string[]): number {
  let open = 0;
  let total = 0;
  for (const part of paragraphs.flatMap(splitParts)) {
    const count = words(part.original).length;
    total += count;
    if (!part.kept) open += count;
  }
  return total === 0 ? 1 : open / total;
}

export interface KeptPart extends Part {
  text: string;
}

export interface KeepResult {
  text: string;
  parts: KeptPart[];
  /** Some part was asked twice, because its first answer left out most of it. */
  askedAgain?: true;
}

/**
 * Simplifies a paragraph around its rule sentences. Each part between them is
 * an ordinary request with the same prompt, as if it were a paragraph of its
 * own, so the model never sees a kept sentence and cannot change it.
 */
export async function simplifyAroundRules(
  provider: ChatProvider,
  paragraph: string,
  options: SimplifyOptions,
): Promise<KeepResult> {
  const parts: KeptPart[] = [];
  let askedAgain = false;
  for (const part of splitParts(paragraph)) {
    if (part.kept) {
      parts.push({ ...part, text: part.original });
      continue;
    }
    const result = await simplifyParagraph(provider, part.original, options);
    if (result.askedAgain) askedAgain = true;
    parts.push({ ...part, text: result.text });
  }
  // Local models often put every sentence on its own line; then kept ones too.
  const separator = parts.some((part) => part.text.includes('\n')) ? '\n' : ' ';
  return {
    text: parts.map((part) => part.text).join(separator),
    parts,
    ...(askedAgain ? { askedAgain: true as const } : {}),
  };
}
