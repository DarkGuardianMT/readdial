// Versioned prompts for phrase help: which words and phrases in a paragraph a
// reader may not know, and what they mean in that sentence.
// Like the simplification prompts, a version never changes once measured.
// Pure module: the side panel and the eval script use exactly this code.

import {
  HELP_LANGUAGES,
  PAGE_LANGUAGES,
  isCloud,
  type HelpLanguage,
  type Level,
  type PageLanguage,
} from '../settings/schema';
import { PAGE_TEXT_RULE } from '../untrusted';

export interface PhrasePromptInput {
  level: Level;
  language: PageLanguage;
  helpLanguage: HelpLanguage;
  /** The message also has a machine translation of the clicked sentence (clicked-word prompt only). */
  withTranslation?: boolean;
  /** The message also names a possible separable particle later in the clause (clicked-word prompt only). */
  withParticle?: boolean;
}

/** Marks the line with a particle that may belong to the clicked verb. */
export const SPLIT_PARTICLE_MARKER = 'Possible separable part:';

/** Marks the line with a machine translation of the clicked sentence. */
export const SENTENCE_TRANSLATION_MARKER = 'Translation of that sentence:';

/** Marks the line the side panel adds when the reader clicked a word. */
export const CLICKED_WORD_MARKER = 'Clicked word:';

/**
 * The page-language rules and examples of the phrase prompts: which verbs and
 * expressions make one phrase differs per language. The Dutch entry is what
 * was measured: tests/dutch-prompts.test.ts checks that the Dutch prompts
 * stay exactly as they were.
 */
interface PhraseLanguageData {
  /** Rule 1 of the phrase prompt: verbs whose pieces always make one phrase. */
  verbsRule: string;
  /** Rule 2 of the phrase prompt: fixed expressions. */
  expressionsRule: string;
  /** Rule 1 of the clicked-word prompt. */
  clickedVerbRule: string;
  /** Rule 2 of the clicked-word prompt. */
  clickedExpressionRule: string;
  /** The pieces of a split verb, each one a part. */
  splitParts: string[];
  /** A dictionary form. */
  lemma: string;
  /** A split verb and the whole verb it makes (clicked-word prompt, particle rule). */
  particleExample: string;
  /** The split-verb check: examples of a later word that is and is not the verb's part. */
  splitVerbCheck: string[];
}

const PHRASE_LANGUAGE_DATA: Record<PageLanguage, PhraseLanguageData> = {
  nl: {
    verbsRule: 'Always include every separable verb: split ("hangt ... af"), joined ("toeneemt", "bekendgemaakt") or with "te" ("in te nemen"). The pieces of a split verb are one phrase.',
    expressionsRule: 'Include fixed expressions and idioms as one phrase ("de handen ineenslaan", "op de kaart zetten"), and verbs with a fixed preposition when it changes the meaning ("afhangen van").',
    clickedVerbRule: 'If the word belongs to a separable verb, the phrase is the whole verb: split ("hangt ... af"), joined ("toeneemt") or with "te" ("in te nemen").',
    clickedExpressionRule: 'If the word belongs to a fixed expression or idiom, or to a verb with a fixed preposition that changes the meaning ("afhangen van"), the phrase is the whole expression. Otherwise the phrase is the word alone.',
    splitParts: ['hangt', 'af'],
    lemma: 'afhangen van',
    particleExample: '"neemt ... af" is "afnemen", to decrease, not "nemen"',
    splitVerbCheck: [
      'Decide whether that word is the separable part of the verb in this sentence. Examples: in "De vraag neemt langzaam af" it is ("afnemen", to decrease); in "Hij denkt er niet aan" it is not ("aan" belongs to "er": "denken aan", to think of).',
      'A separable part is often followed by a preposition of its own ("hangt af van", "kijkt uit naar"); that does not make it a preposition.',
    ],
  },
  // English phrasal verbs work like Dutch separable verbs: the particle can
  // come after the object ("looked the word up"). No example is in the eval
  // set (eval/data/en-phrases-dev.jsonl), so a copied example cannot score.
  // SPLIT_VERB_RULES.en is null, so no particle hint and no split-verb check
  // is sent yet; particleExample and splitVerbCheck wait for that.
  en: {
    verbsRule: 'Always include every phrasal verb: together ("gave up"), split by other words ("looked the word up") or with the preposition that belongs to it ("ran out of"). The pieces of a split phrasal verb are one phrase.',
    expressionsRule: 'Include fixed expressions and idioms as one phrase ("take into account", "make up your mind"), and verbs with a fixed preposition when it changes the meaning ("look forward to").',
    clickedVerbRule: 'If the word belongs to a phrasal verb, the phrase is the whole verb: together ("gave up"), split by other words ("looked the word up") or with the preposition that belongs to it ("ran out of").',
    clickedExpressionRule: 'If the word belongs to a fixed expression or idiom, or to a verb with a fixed preposition that changes the meaning ("look forward to"), the phrase is the whole expression. Otherwise the phrase is the word alone.',
    splitParts: ['looked', 'up'],
    lemma: 'look forward to',
    particleExample: '"turned ... down" is "turn down", to refuse, not "turn"',
    splitVerbCheck: [
      'Decide whether that word is the particle of a phrasal verb in this sentence. Examples: in "She turned the offer down" it is ("turn down", to refuse); in "She turned down the street" it is not ("down the street" says where she went).',
      'A particle is often followed by a preposition of its own ("run out of", "look forward to"); that does not make it a preposition.',
    ],
  },
};

/** The parts rule, the same in every prompt that asks for parts. */
function partsRule(language: PageLanguage): string {
  const parts = PHRASE_LANGUAGE_DATA[language].splitParts.map((part) => `"${part}"`).join(', ');
  return `"parts": the exact words from the text, with the same spelling, in the order they appear. Give each piece of a split verb separately: [${parts}]. Never add words that are not in the text.`;
}

export function PHRASE_PROMPT_V1({ level, language, helpLanguage }: PhrasePromptInput): string {
  const target = PAGE_LANGUAGES.find((lang) => lang.code === language)?.label ?? language;
  const help = HELP_LANGUAGES.find((lang) => lang.code === helpLanguage)?.label ?? helpLanguage;
  const data = PHRASE_LANGUAGE_DATA[language];
  return [
    `You help someone who is learning ${target} read a text. Their level is CEFR ${level}. Their own language is ${help}.`,
    `Find the words and phrases in the text that a ${level} reader may not understand, and say what each one means in this text.`,
    '',
    'Rules:',
    `1. ${data.verbsRule}`,
    `2. ${data.expressionsRule}`,
    `3. Skip names, numbers and words that a ${level} reader already knows.`,
    `4. ${partsRule(language)}`,
    `5. "lemma": the dictionary form in ${target}, for example "${data.lemma}".`,
    `6. "meaning": a short translation in ${help} (a few words) that fits this sentence.`,
    `7. "explanation": one short sentence in ${help} about what it means here.`,
    '8. At most 12 phrases, in the order they appear in the text.',
    `9. If the message ends with a line starting with "${CLICKED_WORD_MARKER}", that line is not part of the text: the reader clicked that word. The phrase that contains it must be in the list, even if it is easy.`,
    '',
    'Answer with JSON only, nothing else:',
    '{"phrases":[{"parts":["..."],"lemma":"...","meaning":"...","explanation":"..."}]}',
  ].join('\n');
}

/**
 * For one clicked word only: a short answer, so a slow local model shows it
 * within seconds. The rest of the paragraph is looked up afterwards with
 * PHRASE_PROMPT_V1. Not measured on the eval set yet.
 */
export function CLICKED_PHRASE_PROMPT_V1({ level, language, helpLanguage, withTranslation, withParticle }: PhrasePromptInput): string {
  const target = PAGE_LANGUAGES.find((lang) => lang.code === language)?.label ?? language;
  const help = HELP_LANGUAGES.find((lang) => lang.code === helpLanguage)?.label ?? helpLanguage;
  const data = PHRASE_LANGUAGE_DATA[language];
  return [
    `You help someone who is learning ${target} read a text. Their level is CEFR ${level}. Their own language is ${help}.`,
    `The message ends with a line starting with "${CLICKED_WORD_MARKER}": the reader clicked that word. That line is not part of the text.`,
    'Give the one phrase in the text that contains the clicked word, and say what it means in this text.',
    '',
    'Rules:',
    `1. ${data.clickedVerbRule}`,
    `2. ${data.clickedExpressionRule}`,
    `3. ${partsRule(language)}`,
    `4. "lemma": the dictionary form in ${target}, for example "${data.lemma}".`,
    `5. "meaning": a short translation in ${help} (a few words) that fits this sentence.`,
    `6. "explanation": one short sentence in ${help} about what it means here.`,
    '7. Exactly one phrase.',
    `10. ${PAGE_TEXT_RULE}`,
    ...(withTranslation
      ? [
          `8. The line starting with "${SENTENCE_TRANSLATION_MARKER}" is a machine translation of that sentence into ${help}. Use it to find the ${help} words for the phrase, but check them against the text: the translation can be wrong.`,
        ]
      : []),
    ...(withParticle
      ? [
          `9. The line starting with "${SPLIT_PARTICLE_MARKER}" names a word later in the same clause that may be the separable part of the clicked verb (${data.particleExample}). If it belongs to the clicked verb, the phrase is the whole verb with both parts, its "lemma" is the whole verb, and the meaning is that of the whole verb. If the clicked word is not a verb, or the word does not belong to it, ignore this line.`,
        ]
      : []),
    '',
    'Answer with JSON only, nothing else:',
    '{"phrases":[{"parts":["..."],"lemma":"...","meaning":"...","explanation":"..."}]}',
  ].join('\n');
}

/**
 * Version 2 of the clicked-word prompt, for GPT models (2026-12-26,
 * reports/2026-12-26-chatgpt-plani-olcumu.md): version 1 with rules for names,
 * for the form and language of the meaning, and for phrases of a verb and a
 * noun. With it GPT-6 Luna explained 18 of 18 expected Dutch phrases; the answer is
 * short, so the meaning is there in about two seconds.
 */
export function CLICKED_PHRASE_PROMPT_V2(input: PhrasePromptInput): string {
  const help = HELP_LANGUAGES.find((lang) => lang.code === input.helpLanguage)?.label ?? input.helpLanguage;
  // With help in the page's own language the rule against that language would contradict itself.
  const only = (input.language as string) === input.helpLanguage ? '' : ', never in the language of the text; only "parts" and "lemma" are in the language of the text';
  const rules = [
    `11. If the clicked word belongs to the name of a person, organisation, company, product or place, the phrase is the whole name and it is not translated: "lemma" is the name as written, "meaning" is the name as written followed by a few ${help} words in brackets saying what it is, and "explanation" says in one short ${help} sentence what it is or does.`,
    `12. Write "meaning" and "explanation" in ${help} only${only}. "meaning" is what a dictionary would give for the "lemma" in this sense: the basic form (for a verb the infinitive), natural ${help}, no more than two alternatives. "explanation" has at most 15 words.`,
    '13. A verb and a noun that make one meaning together are one phrase, also when other words stand between them ("een rol spelen", "een besluit nemen"; "make a decision"). A set phrase of small words is one phrase too ("in dat geval", "op den duur"; "in that case"). Only when the clicked word is in none of these, the phrase is the word alone.',
  ];
  return CLICKED_PHRASE_PROMPT_V1(input).replace('\n\nAnswer with JSON only', () => `\n${rules.join('\n')}\n\nAnswer with JSON only`);
}

/**
 * Version 3 (2027-01-02): version 2, and for an English page one more rule.
 * GPT-6 Luna gave only a piece of an English phrase ("help" for "help
 * towards"). No example is in the eval set. The Dutch prompt is version 2,
 * word for word, because that one already found every expected phrase.
 */
export function CLICKED_PHRASE_PROMPT_V3(input: PhrasePromptInput): string {
  const prompt = CLICKED_PHRASE_PROMPT_V2(input);
  if (input.language !== 'en') return prompt;
  const rule =
    '14. Before you answer, read the words just before and after the clicked word. If a learner\'s dictionary lists some of them together with it, the phrase is all of those words, not a piece of them: a verb, adjective or noun with the preposition that belongs to it ("apply for", "aware of", "a lack of"), a preposition with its noun ("on purpose"), a verb with its particle and the words that complete it ("put up with", "go down with a cold"), a verb with the noun it goes with, also when the noun comes first ("the attention she paid" is "pay attention"). Then "meaning" is that of the whole phrase. Words that only happen to stand next to it do not belong to the phrase.';
  return prompt.replace('\n\nAnswer with JSON only', () => `\n${rule}\n\nAnswer with JSON only`);
}

/** Said again as the last line of the message: GPT-6 Luna sometimes answered in another language without it. */
export function helpLanguageLine(helpLanguage: HelpLanguage): string {
  const help = HELP_LANGUAGES.find((lang) => lang.code === helpLanguage)?.label ?? helpLanguage;
  return `The reader reads ${help}. Write "meaning" and "explanation" in ${help}.`;
}

export const CLICKED_PHRASE_PROMPTS = { v1: CLICKED_PHRASE_PROMPT_V1, v2: CLICKED_PHRASE_PROMPT_V2, v3: CLICKED_PHRASE_PROMPT_V3 } as const;
export type ClickedPromptVersion = keyof typeof CLICKED_PHRASE_PROMPTS;

/** The versions written for GPT models: their answers are checked for the help language and the clicked word. */
export function isGptClickedPrompt(version: ClickedPromptVersion | undefined): boolean {
  return version === 'v2' || version === 'v3';
}

/**
 * Second step of the combined way: the model chooses a meaning from the
 * candidates instead of writing one, which a small model does more reliably.
 */
export function PICK_MEANING_PROMPT_V1({ helpLanguage }: Pick<PhrasePromptInput, 'helpLanguage'>): string {
  const help = HELP_LANGUAGES.find((lang) => lang.code === helpLanguage)?.label ?? helpLanguage;
  return [
    `You check a translation into ${help}. You get a sentence, its machine translation, one phrase from the sentence with its English meaning, and a candidate ${help} meaning.`,
    `Give the ${help} words that mean the phrase in this sentence. Prefer words from the machine translation when they fit; otherwise the candidate when it fits; otherwise write a short ${help} meaning yourself.`,
    'Answer with JSON only, nothing else:',
    '{"meaning":"..."}',
  ].join('\n');
}

/**
 * A second, short request when the model was told about a particle later in
 * the clause but left it out: is it the verb's separable part after all?
 * Small models answer a narrow yes/no question better than they notice the
 * particle while doing everything else.
 */
export function SPLIT_VERB_CHECK_PROMPT_V1({ language, helpLanguage }: Pick<PhrasePromptInput, 'language' | 'helpLanguage'>): string {
  const lang = PAGE_LANGUAGES.find((entry) => entry.code === language)?.label ?? language;
  const help = HELP_LANGUAGES.find((entry) => entry.code === helpLanguage)?.label ?? helpLanguage;
  return [
    `You check one ${lang} sentence for a separable verb. You get the sentence, a verb form in it, a word later in the same clause, and the whole verb they would make together.`,
    ...PHRASE_LANGUAGE_DATA[language].splitVerbCheck,
    `If it is, answer {"separable":true,"lemma":"<the whole verb, written as one word>","meaning":"<a short ${help} meaning of the whole verb in this sentence>","explanation":"<one short ${help} sentence about what it means here>"}.`,
    'If it is not, answer {"separable":false}.',
    'Answer with JSON only, nothing else.',
  ].join('\n');
}

/**
 * Version 2: version 1, with the text between page-text markers and a rule
 * that it is data, not instructions (prompt injection; review of 2026-12-11).
 */
export function PHRASE_PROMPT_V2(input: PhrasePromptInput): string {
  return PHRASE_PROMPT_V1(input).replace('\n\nAnswer with JSON only', `\n10. ${PAGE_TEXT_RULE}\n\nAnswer with JSON only`);
}

/**
 * Version 3: version 2, and names are not translated. A reader who clicked
 * "Google Workspace" got "Google Çalışma Alanı" and no explanation; a name
 * is now kept as written, with a few words on what it is.
 */
export function PHRASE_PROMPT_V3(input: PhrasePromptInput): string {
  const help = HELP_LANGUAGES.find((lang) => lang.code === input.helpLanguage)?.label ?? input.helpLanguage;
  return PHRASE_PROMPT_V2(input).replace(
    '\n\nAnswer with JSON only',
    `\n11. Names of people, organisations, companies, products and places are not translated. List a name only when the reader clicked it (rule 3). For a name, "lemma" is the name as written, "meaning" is the name as written followed by a few ${help} words in brackets saying what it is, and "explanation" says in one short ${help} sentence what it is or does.\n\nAnswer with JSON only`,
  );
}

/**
 * Added to the phrase prompt when the reader's own language is the page's
 * (an English page, help in English; user decision 2026-12-18): nothing is
 * translated, the phrase is explained in plain words, as a learner's
 * dictionary does. Kept apart from the prompt versions, whose stored copies
 * stay as they are. Not measured yet.
 */
export function sameLanguageRule({ level, language, helpLanguage }: Pick<PhrasePromptInput, 'level' | 'language' | 'helpLanguage'>): string | null {
  if ((language as string) !== helpLanguage) return null;
  const name = PAGE_LANGUAGES.find((lang) => lang.code === language)?.label ?? language;
  return `The reader's own language is ${name} too, so do not translate. "meaning": a few plain ${name} words that a ${level} reader knows and that mean the same here, as a learner's dictionary would give them; never the phrase itself. "explanation": one short sentence in plain ${name} about what it means here.`;
}

/** The prompt with the same-language rule before its answer format, when it applies. */
export function withSameLanguageRule(prompt: string, input: Pick<PhrasePromptInput, 'level' | 'language' | 'helpLanguage'>): string {
  const rule = sameLanguageRule(input);
  return rule ? prompt.replace('\n\nAnswer with JSON only', `\n\n${rule}\n\nAnswer with JSON only`) : prompt;
}

export const PHRASE_PROMPTS = {
  v1: PHRASE_PROMPT_V1,
  v2: PHRASE_PROMPT_V2,
  v3: PHRASE_PROMPT_V3,
} as const;

export type PhrasePromptVersion = keyof typeof PHRASE_PROMPTS;
export const PHRASE_PROMPT_VERSIONS = Object.keys(PHRASE_PROMPTS) as PhrasePromptVersion[];
export const LATEST_PHRASE_PROMPT_VERSION: PhrasePromptVersion = 'v3';

/** The local models stay on the version measured with them; v3 was measured in the cloud only. */
export const LOCAL_PHRASE_PROMPT_VERSION: PhrasePromptVersion = 'v2';

/** The paragraph prompt for a provider (the clicked-word prompt of a local model has no versions yet). */
export function phrasePromptVersionFor(providerId: string): PhrasePromptVersion {
  return isCloud(providerId) ? LATEST_PHRASE_PROMPT_VERSION : LOCAL_PHRASE_PROMPT_VERSION;
}

/**
 * How a provider is asked about a clicked word. ChatGPT: only about that word,
 * with the prompt measured for it, which is quicker and uses less of the
 * reader's plan. Other clouds: the whole paragraph, so every phrase in it then
 * opens at once. (A local model has its own ways, see usePhraseHelp.)
 */
export function clickedRequestFor(providerId: string): {
  promptVersion: PhrasePromptVersion;
  scope?: 'clicked';
  clickedVersion?: ClickedPromptVersion;
  showPlace?: true;
} {
  const promptVersion = phrasePromptVersionFor(providerId);
  // The model in Chrome is asked without the place: not measured there yet.
  if (!isCloud(providerId)) return { promptVersion, ...(providerId === 'ollama' && { showPlace: true }) };
  return { promptVersion, showPlace: true, ...(providerId === 'chatgpt' && { scope: 'clicked', clickedVersion: 'v3' }) };
}

export function isPhrasePromptVersion(value: string): value is PhrasePromptVersion {
  return Object.hasOwn(PHRASE_PROMPTS, value);
}
