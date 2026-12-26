// Versioned prompts for simplifying a paragraph.
// A prompt version never changes once it has been measured: improvements go
// into a new version (v2, v3, …), so eval reports stay comparable.
// Pure module: no browser APIs, so the eval script uses exactly this code.

import { PAGE_LANGUAGES, isCloud, type Level, type PageLanguage } from '../settings/schema';
import { PAGE_TEXT_RULE } from '../untrusted';

/** What each CEFR level means for the rewritten text. */
export const LEVEL_DESCRIPTORS_V1: Record<Level, string> = {
  A2: [
    'Level A2 (basic):',
    '- Very short sentences: at most about 10 words, one idea per sentence.',
    '- Only very common, everyday words. Replace every rare, formal or official word with a simple one.',
    '- Use the present tense where possible; otherwise the simple past or the present perfect.',
    '- No passive voice and almost no subordinate clauses. Split long sentences into several short ones.',
  ].join('\n'),
  B1: [
    'Level B1 (intermediate):',
    '- Short, clear sentences: at most about 15 words.',
    '- Common words from daily life, work and the news. Replace rare, formal, official or technical words with common ones.',
    '- Simple tenses. Avoid the passive voice where an active sentence is just as clear.',
    '- At most one subordinate clause per sentence. Split long sentences.',
  ].join('\n'),
  B2: [
    'Level B2 (upper intermediate):',
    '- Keep the style of the original, but split very long sentences (more than about 25 words).',
    '- Replace rare, very formal or technical words and jargon with more common ones.',
    '- Normal grammar is fine, including the passive voice and subordinate clauses.',
  ].join('\n'),
};

/**
 * Version 5: A2 is about clear sentences, not short ones (2026-12-18,
 * reports/2026-12-18-a2-haiku-ve-yeni-a2-tanimi-denemesi.md). The V1 text
 * ("at most about 10 words, one idea per sentence") made models chop
 * sentences and drop the parts that limit them: "vermoed", "or" between two
 * licences, the purpose of a letter. With this text the cloud model's heavy
 * A2 errors went from 3 to 1 in Dutch and from 3 to 1 in English. B1 and B2
 * are unchanged.
 */
export const LEVEL_DESCRIPTORS_V5: Record<Level, string> = {
  ...LEVEL_DESCRIPTORS_V1,
  A2: [
    'Level A2 (basic):',
    '- Simplifying is not shortening: keep every piece of information. The text may be as long as the original, or longer.',
    '- Replace every rare, formal, official or technical word with a common word or a few common words that mean exactly the same in this sentence. Do not keep the hard word with an explanation next to it.',
    '- Split a long sentence that carries two or more ideas into short sentences of about 8 to 12 words, one idea each. Keep a short sentence with one idea as it is.',
    '- When you split, keep the link between the sentences with a simple word ("because", "but", "so", "then", "if"), and say again who or what the new sentence is about.',
    '- The parts that limit the meaning stay: which people or things are meant, "or" and "and" between conditions, and why something is done.',
    '- Use common tenses. Use active sentences where that keeps the meaning.',
  ].join('\n'),
};

function languageName(code: PageLanguage): string {
  return PAGE_LANGUAGES.find((language) => language.code === code)?.label ?? code;
}

/**
 * The page-language words and examples of rule 4: it keeps the meaning of
 * "not", conditions and uncertainty, and the words that carry them differ per
 * language. The sentences around them are the same for every language.
 * The Dutch entry is what was measured: tests/dutch-prompts.test.ts checks
 * that the Dutch prompts stay exactly as they were.
 */
interface KeepRuleWords {
  /** v1: examples of a negation. */
  negations: string[];
  /** v1: examples of a condition. */
  conditions: string[];
  /** v3, v4: the words that say "not". */
  not: string;
  /** v3, v4: the words that make a condition. */
  condition: string;
  /** v3, v4: the words that make a statement uncertain. */
  uncertainty: string;
  /** v5, when it differs from `uncertainty`. */
  uncertaintyV5?: string;
  /** v4: how a part starts that says which people or things are meant. */
  whichPart: string[];
  /** v3, v4: how to split a sentence with a condition. */
  splitCondition: string;
  /** v3: original → rewritten. Made up, not from the eval set. */
  examplesV3: [string, string][];
  /** v4: as v3, about topics no news paragraph is about. */
  examplesV4: [string, string][];
}

const KEEP_RULE_WORDS: Record<PageLanguage, KeepRuleWords> = {
  nl: {
    negations: ['niet', 'geen', 'nooit', 'niemand', 'niets'],
    conditions: ['als', 'tenzij', 'alleen als', 'Heeft u …? Dan …'],
    not: 'niet, geen, nooit, niemand, niets, and words like "onvoldoende" or "zonder"',
    condition: 'als, tenzij, alleen als, zolang, indien',
    uncertainty: 'misschien, waarschijnlijk, mogelijk, vermoedelijk, zou',
    whichPart: ['die …', 'dat …'],
    splitCondition: 'To split a sentence with a condition, ask a question and answer with "Dan".',
    examplesV3: [
      ['Als u minder dan 20 uur per week werkt, krijgt u geen toeslag.', 'Werkt u minder dan 20 uur per week? Dan krijgt u geen toeslag.'],
      ['Huurders die hun huur niet op tijd betalen, krijgen een boete.', 'Betaalt een huurder de huur niet op tijd? Dan krijgt hij een boete.'],
      ['De brand is vermoedelijk door kortsluiting ontstaan.', 'De brand komt waarschijnlijk door kortsluiting.'],
      ['Tenzij het gaat sneeuwen, rijdt de bus.', 'De bus rijdt. Alleen als het gaat sneeuwen, rijdt de bus niet.'],
    ],
    examplesV4: [
      ["Als de kat 's ochtends honger heeft, krijgt hij geen brokjes maar vis.", "Heeft de kat 's ochtends honger? Dan krijgt hij vis en geen brokjes."],
      ['Planten die je in de winter niet binnen zet, gaan dood.', 'Zet je een plant in de winter niet binnen? Dan gaat hij dood.'],
      ['De taart is vermoedelijk door de hond opgegeten.', 'De hond heeft de taart waarschijnlijk opgegeten.'],
      ['Tenzij het regent, spelen de kinderen buiten.', 'Regent het niet? Dan spelen de kinderen buiten.'],
    ],
  },
  // English (2026-12-18). The cloud starts on v4, local models on v2; v3 is
  // filled in for completeness, not measured. "If …, …" is plain English at
  // every level, so a condition keeps that form instead of the Dutch question.
  en: {
    negations: ['not', 'no', 'never', 'nobody', 'nothing'],
    conditions: ['if', 'unless', 'only if', 'as long as'],
    not: 'not, no, never, nobody, nothing, and words like "unable", "insufficient" or "without"',
    condition: 'if, unless, only if, as long as, provided that',
    uncertainty: 'may, might, could, probably, possibly, likely, allegedly, expected to',
    // "expected to" left out: in official texts it often means "must" (en-012:
    // "the BBC will be expected to transform …" became "will probably change").
    uncertaintyV5: 'may, might, could, probably, possibly, likely, allegedly',
    whichPart: ['who …', 'that …', 'which …'],
    splitCondition: 'To split a sentence with a condition, start the new sentence with "If"; "unless" may become "if … not".',
    examplesV3: [
      ['If you work fewer than 20 hours per week, you will not receive an allowance.', 'If you work less than 20 hours a week, you do not get an allowance.'],
      ['Tenants who do not pay their rent on time will be fined.', 'If a tenant does not pay the rent on time, the tenant gets a fine.'],
      ['The fire was presumably caused by a short circuit.', 'The fire was probably caused by a short circuit.'],
      ['Unless it snows, the bus will run.', 'If it does not snow, the bus will run.'],
    ],
    examplesV4: [
      ['If the cat is hungry in the morning, it does not get dry food but fish.', 'If the cat is hungry in the morning, it gets fish, not dry food.'],
      ['Plants that you do not bring inside in winter will die.', 'If you do not bring a plant inside in winter, it will die.'],
      ['The cake was presumably eaten by the dog.', 'The dog probably ate the cake.'],
      ['Unless it rains, the children play outside.', 'If it does not rain, the children play outside.'],
    ],
  },
};

const quoted = (words: string[]) => words.map((word) => `"${word}"`).join(', ');
const exampleLines = (examples: [string, string][]) =>
  examples.map(([original, rewritten]) => `   - "${original}" → "${rewritten}"`).join('\n');

function keepRuleV1(language: PageLanguage): string {
  const words = KEEP_RULE_WORDS[language];
  return `4. Keep every negation (for example ${quoted(words.negations)}) and every condition (for example ${quoted(words.conditions)}). A condition must stay a condition; never turn it into a general fact.`;
}

/** Version 1 of the system prompt. The paragraph itself is the user message. */
export function SIMPLIFY_PROMPT_V1(level: Level, language: PageLanguage): string {
  const name = languageName(language);
  return `You simplify texts for people who are learning ${name}.

Rewrite the paragraph you receive so that a learner at CEFR level ${level} can read it.

${LEVEL_DESCRIPTORS_V1[level]}

Rules:
1. Write in ${name}, the language of the paragraph. Never translate it into another language.
2. Keep the meaning exactly. Do not add facts, opinions or explanations that are not in the paragraph, and do not leave out facts.
3. Keep every number, amount, date, time and unit exactly as written, with the same digits. Keep names of people, places and organisations.
${keepRuleV1(language)}
5. Keep the order of the information.
6. If the paragraph is already easy enough for level ${level}, change only what is needed.
7. Reply with the rewritten paragraph only: no title, no introduction, no notes, no quotation marks, no Markdown.`;
}

/**
 * Version 2: version 1, with the paragraph sent between page-text markers and
 * a rule that it is data, not instructions (prompt injection; review of
 * 2026-12-11). The user message is built by buildSimplifyMessages.
 */
export function SIMPLIFY_PROMPT_V2(level: Level, language: PageLanguage): string {
  return `${SIMPLIFY_PROMPT_V1(level, language).replace(
    'Rewrite the paragraph you receive',
    'Rewrite the paragraph you receive between the page-text markers',
  )}
8. ${PAGE_TEXT_RULE}`;
}

/**
 * Rule 4 of version 3: instead of "keep these words", how to rewrite them
 * safely. Simplifying (above all at A2: short sentences, almost no
 * subordinate clauses) means splitting sentences and changing conjunctions;
 * a rule that only says "keep" can push the model to drop the condition or
 * to keep the long sentence.
 */
function keepRuleV3(language: PageLanguage): string {
  const words = KEEP_RULE_WORDS[language];
  return `4. You may split sentences, change the word order and replace conjunctions, but three kinds of meaning must stay in the text:
   - "not": ${words.not};
   - a condition: ${words.condition};
   - uncertainty: ${words.uncertainty}.
   A condition stays a condition and uncertainty stays uncertainty; never turn them into a plain fact. ${words.splitCondition} For example:
${exampleLines(words.examplesV3)}`;
}

/**
 * Version 3: version 2 with rule 4 rewritten from "keep these words" to "how
 * to rewrite them safely" (2026-12-12; reports/2026-12-12-meaning-check-precision.md).
 */
export function SIMPLIFY_PROMPT_V3(level: Level, language: PageLanguage): string {
  return withRule4(SIMPLIFY_PROMPT_V2(level, language), language, keepRuleV3(language));
}

/**
 * Rule 4 of version 4. Measured on v3: a local model (Qwen3.5 4B) copied an
 * example into a paragraph ("Werkt u minder dan 35 minuten?" in a text about
 * train tickets). The examples are now about cats, plants and cake, which no
 * news paragraph is about, so a copy stands out; the rule says they show the
 * form only. A part that says which people or things are meant ("die …") must
 * stay: v3 still dropped one, and its "niet" with it.
 */
function keepRuleV4(language: PageLanguage, uncertainty = KEEP_RULE_WORDS[language].uncertainty): string {
  const words = KEEP_RULE_WORDS[language];
  return `4. You may split sentences, change the word order and replace conjunctions, but three kinds of meaning must stay in the text:
   - "not": ${words.not};
   - a condition: ${words.condition};
   - uncertainty: ${uncertainty}.
   A condition stays a condition and uncertainty stays uncertainty; never turn them into a plain fact. A part that says which people or things are meant (${quoted(words.whichPart)}) must stay too; make it a sentence of its own if needed. ${words.splitCondition}
   The examples below only show the form. Use the words, facts and topic of the paragraph itself; never take words, numbers or topics from the examples.
${exampleLines(words.examplesV4)}`;
}

/** Version 4: version 3 with examples that cannot be mistaken for content (2026-12-12). */
export function SIMPLIFY_PROMPT_V4(level: Level, language: PageLanguage): string {
  return withRule4(SIMPLIFY_PROMPT_V2(level, language), language, keepRuleV4(language));
}

/**
 * Version 5: version 4 with the A2 text of LEVEL_DESCRIPTORS_V5, and for
 * English an uncertainty list without "expected to". Dutch B1 and B2 are
 * the same as in version 4.
 */
export function SIMPLIFY_PROMPT_V5(level: Level, language: PageLanguage): string {
  const words = KEEP_RULE_WORDS[language];
  const v4 = withRule4(SIMPLIFY_PROMPT_V2(level, language), language, keepRuleV4(language, words.uncertaintyV5 ?? words.uncertainty));
  if (!v4.includes(LEVEL_DESCRIPTORS_V1[level])) throw new Error('Prompt v4 changed: level text not found.');
  return v4.replace(LEVEL_DESCRIPTORS_V1[level], () => LEVEL_DESCRIPTORS_V5[level]);
}

/**
 * Version 6, for local models: version 2 with the A2 text of version 5.
 * Local models stayed on v2 because the rule 4 of v3/v4 gave Qwen new errors;
 * this keeps that rule 4 and changes only the A2 text, so B1 and B2 are the
 * same as v2.
 */
export function SIMPLIFY_PROMPT_V6(level: Level, language: PageLanguage): string {
  const v2 = SIMPLIFY_PROMPT_V2(level, language);
  if (!v2.includes(LEVEL_DESCRIPTORS_V1[level])) throw new Error('Prompt v2 changed: level text not found.');
  return v2.replace(LEVEL_DESCRIPTORS_V1[level], () => LEVEL_DESCRIPTORS_V5[level]);
}

/**
 * Added by version 7 for GPT models. The examples are made up, not from the
 * eval set, and stay Dutch for English pages too: that is what was measured.
 */
const GPT_RULES = [
  '9. When something needs two or more conditions at the same time ("en"), keep them together in one sentence, so that nobody thinks one of them is enough. For example: "Je mag mee als je een kaartje hebt en ouder bent dan 6 jaar." → "Heb je een kaartje en ben je ouder dan 6 jaar? Dan mag je mee."',
  '10. If the paragraph does not say who does, gets or pays something, do not fill in who it is. Leave it open, as the paragraph does. For example: "De winkel kan dubbele kosten voorkomen." → "De winkel kan zorgen dat kosten niet twee keer worden betaald." It does not say who pays.',
  '11. Do not change what a word says about cause and time: a direct cause ("directe aanleiding") is not the same as "right away" ("meteen").',
  '12. Write one running paragraph without line breaks.',
].join('\n');
const GPT_HARD_WORDS_A2 =
  '13. Look again at every word of more than about ten letters and every word from law, government, technology or business. If a learner at level A2 would have to look it up, use common words instead, also when the word is in the original. Names stay.';

/**
 * Version 7, for GPT models (the reader's ChatGPT plan): version 5 with rules
 * against the errors GPT-6 Luna made with it. With them it made no heavy
 * meaning error in 23 Dutch paragraphs, at A2 and at B1 (2026-12-26,
 * reports/2026-12-26-chatgpt-plani-olcumu.md).
 */
export function SIMPLIFY_PROMPT_V7(level: Level, language: PageLanguage): string {
  return `${SIMPLIFY_PROMPT_V5(level, language)}\n${GPT_RULES}${level === 'A2' ? `\n${GPT_HARD_WORDS_A2}` : ''}`;
}

/** Version 2 with its rule 4 replaced by another one. */
function withRule4(v2: string, language: PageLanguage, rule: string): string {
  const ruleV1 = keepRuleV1(language);
  if (!v2.includes(ruleV1)) throw new Error('Prompt v2 changed: rule 4 not found.');
  return v2.replace(ruleV1, () => rule);
}

export const SIMPLIFY_PROMPTS = {
  v1: SIMPLIFY_PROMPT_V1,
  v2: SIMPLIFY_PROMPT_V2,
  v3: SIMPLIFY_PROMPT_V3,
  v4: SIMPLIFY_PROMPT_V4,
  v5: SIMPLIFY_PROMPT_V5,
  v6: SIMPLIFY_PROMPT_V6,
  v7: SIMPLIFY_PROMPT_V7,
} as const;

/** Versions whose paragraph goes between page-text markers. */
export function marksPageText(version: PromptVersion): boolean {
  return version !== 'v1';
}

export type PromptVersion = keyof typeof SIMPLIFY_PROMPTS;
export const PROMPT_VERSIONS = Object.keys(SIMPLIFY_PROMPTS) as PromptVersion[];
/** The newest version for cloud models of any maker (OpenRouter). */
export const LATEST_PROMPT_VERSION: PromptVersion = 'v5';

/**
 * Local models use v6: v2 with the A2 text of v5 (2026-12-18,
 * reports/2026-12-18-yerel-a2-v6-olcumu.md). At A2, Qwen3.5 4B made 4 heavy
 * meaning errors in 23 Dutch paragraphs instead of 11, and 5 instead of 10 in
 * English, and no longer answered in broken fragments; it does replace fewer
 * hard words. Local models did not move to v3/v4 (2026-12-12,
 * reports/2026-12-12-prompt-v3-comparison.md): Qwen used their "question + Dan"
 * form too often and in the wrong places, and was ~1.3 s slower per paragraph.
 */
export const LOCAL_PROMPT_VERSION: PromptVersion = 'v6';

/** For the reader's ChatGPT plan, whose model is always the same one. */
export const CHATGPT_PROMPT_VERSION: PromptVersion = 'v7';

/** The prompt version for a provider: local models and GPT have their own. */
export function promptVersionFor(providerId: string): PromptVersion {
  if (providerId === 'chatgpt') return CHATGPT_PROMPT_VERSION;
  return isCloud(providerId) ? LATEST_PROMPT_VERSION : LOCAL_PROMPT_VERSION;
}

export function isPromptVersion(value: string): value is PromptVersion {
  return Object.hasOwn(SIMPLIFY_PROMPTS, value);
}
