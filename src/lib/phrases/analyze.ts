// Phrase help: asks a model which words and phrases in one paragraph a reader
// may not know, checks the JSON it sends back and finds the phrases in the text.
// Pure module: the side panel and the eval script call the same function.

import { ProviderError, type ChatMessage, type ChatOptions, type ChatPriority, type ChatProvider, type ChatResult, type Usage } from '../providers/types';
import type { HelpLanguage, Level, PageLanguage } from '../settings/schema';
import { findParts, locatePhrases, placeOfRepeatedWord, sentenceAt, tokenize, wordAt, type Located } from './locate';
import { inOtherLanguage } from './help-language';
import { completePhrase, findSplitParticle, splitVerbParticle, withTokens } from './split-verbs';
import { asPageText, stripPageTextMarkers } from '../untrusted';
import {
  CLICKED_PHRASE_PROMPTS,
  CLICKED_WORD_MARKER,
  SENTENCE_TRANSLATION_MARKER,
  SPLIT_PARTICLE_MARKER,
  SPLIT_VERB_CHECK_PROMPT_V1,
  LATEST_PHRASE_PROMPT_VERSION,
  PHRASE_PROMPTS,
  helpLanguageLine,
  isGptClickedPrompt,
  withSameLanguageRule,
  type ClickedPromptVersion,
  type PhrasePromptVersion,
} from './prompts';
import { uiText } from '../i18n';

export interface Phrase {
  /** The words as they appear in the text; several for a split verb. */
  parts: string[];
  /** Dictionary form, e.g. "afhangen van". */
  lemma: string;
  /** Short translation in the help language. */
  meaning: string;
  /** One sentence in the help language about the meaning here. */
  explanation: string;
}

export type LocatedPhrase = Located<Phrase>;

export interface PhraseOptions {
  level: Level;
  language: PageLanguage;
  helpLanguage: HelpLanguage;
  /** Character offset of the word the reader clicked, if any. */
  focus?: number;
  /**
   * "paragraph" (default): every phrase a reader may not know.
   * "clicked": only the phrase with the clicked word (needs `focus`): a much
   * shorter answer, for a slow local model.
   */
  scope?: 'paragraph' | 'clicked';
  /** With scope "clicked": a machine translation of the clicked sentence, as a hint. */
  sentenceTranslation?: string;
  promptVersion?: PhrasePromptVersion;
  /** The prompt of scope "clicked"; v2 and v3 are for GPT models. Default: v1. */
  clickedVersion?: ClickedPromptVersion;
  /**
   * Say which one was clicked when the word is in its sentence more than once.
   * With scope "clicked", an answer about other words is asked again without it.
   * clickedRequestFor says which providers this was measured with.
   */
  showPlace?: boolean;
  signal?: AbortSignal;
  /** See ChatOptions: "background" for a lookup the reader did not ask for. */
  priority?: ChatPriority;
}

export interface PhraseResult {
  /** Phrases found in the text, in the order the model gave them. */
  phrases: LocatedPhrase[];
  /** How many phrases the model named that are not in the text (left out). */
  dropped: number;
  model: string;
  promptVersion: PhrasePromptVersion;
  usage?: Usage;
  /** Model requests: one more when a separable verb was checked, or when the list missed the clicked word. */
  requests: number;
  /**
   * The model left out a particle it was told about, and a second request
   * checked it: "joined" (it is the verb's part), "apart" or "unusable".
   */
  splitVerb?: 'joined' | 'apart' | 'unusable';
}

// A list of 12 phrases is about 1 000 tokens; models that think first need more.
const MAX_OUTPUT_TOKENS = 4096;
// One phrase is under 100 tokens.
const MAX_CLICKED_OUTPUT_TOKENS = 512;
const MAX_SPLIT_CHECK_TOKENS = 192;
const TEMPERATURE = 0.2;

const PHRASE_SCHEMA = {
  type: 'object',
  properties: {
    phrases: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        properties: {
          parts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 },
          lemma: { type: 'string' },
          meaning: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['parts', 'lemma', 'meaning', 'explanation'],
      },
    },
  },
  required: ['phrases'],
};

export function buildPhraseMessages(
  text: string,
  options: Pick<PhraseOptions, 'level' | 'language' | 'helpLanguage' | 'focus' | 'scope' | 'sentenceTranslation' | 'promptVersion' | 'clickedVersion' | 'showPlace'>,
): ChatMessage[] {
  const clicked = options.scope === 'clicked' && options.focus !== undefined;
  const version = options.promptVersion ?? LATEST_PHRASE_PROMPT_VERSION;
  const prompt = clicked ? CLICKED_PHRASE_PROMPTS[options.clickedVersion ?? 'v1'] : PHRASE_PROMPTS[version];
  // The page text goes between markers (v1 of the paragraph prompt predates them).
  const user = clicked || version !== 'v1' ? asPageText(text) : text;
  // The lines after the text quote words from the page too. They must not hold
  // markers: a page could end the block of page text early and look like us.
  let after = '';
  const word = options.focus !== undefined ? wordAt(text, options.focus) : undefined;
  if (word && options.focus !== undefined) {
    after += `\n\n${CLICKED_WORD_MARKER} "${word.word}" in "${sentenceAt(text, options.focus)}"`;
    const place = options.showPlace ? placeOfRepeatedWord(text, options.focus) : null;
    if (place) after += `\nThat word is in the sentence more than once. The reader clicked the one between square brackets: "${place}"`;
  }
  const withTranslation = clicked && word !== undefined && Boolean(options.sentenceTranslation);
  if (withTranslation) after += `\n${SENTENCE_TRANSLATION_MARKER} "${options.sentenceTranslation}"`;
  const particle = clicked && word !== undefined && options.focus !== undefined ? splitVerbParticle(text, options.focus, options.language) : null;
  if (particle) after += `\n${SPLIT_PARTICLE_MARKER} "${particle}"`;
  if (clicked && isGptClickedPrompt(options.clickedVersion)) after += `\n\n${helpLanguageLine(options.helpLanguage)}`;
  return [
    { role: 'system', content: withSameLanguageRule(prompt({ ...options, withTranslation, withParticle: particle !== null }), options) },
    { role: 'user', content: user + stripPageTextMarkers(after) },
  ];
}

/**
 * Reads the model's answer. Tolerates code fences and text around the JSON;
 * drops entries that miss a field. Throws when there is no phrase list at all.
 */
export function parsePhraseAnswer(raw: string): Phrase[] {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  let json: unknown = null;
  if (start >= 0 && end > start) {
    try {
      json = JSON.parse(raw.slice(start, end + 1));
    } catch {
      json = null;
    }
  }
  const list = isRecord(json) ? json.phrases : undefined;
  if (!Array.isArray(list)) {
    throw new ProviderError('bad-response', uiText().details.noPhraseList);
  }
  const phrases: Phrase[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const parts = readParts(entry.parts);
    const { lemma, meaning, explanation } = entry;
    if (parts.length === 0 || typeof meaning !== 'string' || meaning.trim() === '') continue;
    // A meaning is a few words and an explanation one sentence: far longer is not phrase help.
    if (!fitsPhraseHelp(meaning, explanation)) continue;
    phrases.push({
      parts,
      lemma: typeof lemma === 'string' ? lemma.trim() : parts.join(' '),
      meaning: meaning.trim(),
      explanation: typeof explanation === 'string' ? explanation.trim() : '',
    });
  }
  return phrases;
}

/** The words of a phrase. Models sometimes write one string instead of a list: "erger" for ["erger"]. */
function readParts(value: unknown): string[] {
  const list: unknown[] = typeof value === 'string' ? value.split(/\.{3}|…/) : Array.isArray(value) ? value : [];
  return list.filter((part): part is string => typeof part === 'string' && part.trim() !== '').map((part) => part.trim());
}

export async function analyzePhrases(
  provider: ChatProvider,
  text: string,
  options: PhraseOptions,
  /** Phrases already shown for this text: new ones never overlap them. */
  already: LocatedPhrase[] = [],
): Promise<PhraseResult> {
  const promptVersion = options.promptVersion ?? LATEST_PHRASE_PROMPT_VERSION;
  const clicked = options.scope === 'clicked' && options.focus !== undefined;
  const forGpt = clicked && isGptClickedPrompt(options.clickedVersion);
  const messages = buildPhraseMessages(text, { ...options, promptVersion });
  const chatOptions: ChatOptions = {
    maxTokens: clicked ? MAX_CLICKED_OUTPUT_TOKENS : MAX_OUTPUT_TOKENS,
    temperature: TEMPERATURE,
    responseFormat: 'json',
    jsonSchema: PHRASE_SCHEMA,
    signal: options.signal,
    priority: options.priority,
  };
  let { result, parsed } = await askForPhrases(provider, messages, chatOptions);
  let requests = 1;
  let usage = result.usage;
  if (forGpt && parsed[0] && inOtherLanguage(parsed[0].explanation, options.helpLanguage)) {
    // Rare, so worth one more try; wrong again, and the reader gets an error and Retry, not a text in a foreign language.
    ({ result, parsed } = await askForPhrases(provider, messages, chatOptions));
    requests = 2;
    usage = addUsage(usage, result.usage);
    if (parsed[0] && inOtherLanguage(parsed[0].explanation, options.helpLanguage)) {
      throw new ProviderError('bad-response', uiText().details.helpLanguage);
    }
  }
  const one = clicked ? parsed.slice(0, 1) : parsed;
  const phrases = forGpt ? one.map((phrase) => onClickedWord(text, phrase, options.focus)) : one;
  // Words the dictionary form shows the model forgot to mark (a split verb's particle) are added.
  const placed = locatePhrases(text, phrases, already, options.focus);
  const located: LocatedPhrase[] = [];
  placed.forEach((phrase, index) => {
    const others = [...already, ...located, ...placed.slice(index + 1)];
    located.push(completePhrase(text, phrase, options.language, new Set(others.flatMap((other) => other.tokens))));
  });
  const answer: PhraseResult = {
    phrases: located,
    dropped: phrases.length - located.length,
    model: result.model,
    promptVersion,
    usage,
    requests,
  };
  if (!clicked) return askForClicked(provider, text, options, answer, already);
  if (options.showPlace && missesClick(text, answer, options.focus)) return askWithoutPlace(provider, text, options, answer, already);
  return checkSplitVerb(provider, text, options, answer, already);
}

/** The word is in its sentence more than once, and no phrase of the answer covers the clicked one. */
function missesClick(text: string, answer: PhraseResult, focus: number | undefined): boolean {
  if (focus === undefined || !placeOfRepeatedWord(text, focus)) return false;
  const clicked = tokenize(text).findIndex((token) => focus >= token.start && focus < token.end);
  return !answer.phrases.some((phrase) => phrase.tokens.includes(clicked));
}

/**
 * Shown where the reader clicked, a small model sometimes takes the words next
 * to it: "at work" for the second "at" in "at work or at school". Asked about
 * the word alone it then stays on the word. When that fails or finds nothing,
 * the first answer is kept.
 */
async function askWithoutPlace(
  provider: ChatProvider,
  text: string,
  options: PhraseOptions,
  answer: PhraseResult,
  already: LocatedPhrase[],
): Promise<PhraseResult> {
  try {
    const plain = await analyzePhrases(provider, text, { ...options, showPlace: false }, already);
    return {
      ...(plain.phrases.length > 0 ? plain : answer),
      usage: addUsage(answer.usage, plain.usage),
      requests: answer.requests + plain.requests,
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return answer;
  }
}

/** One request and its phrase list. */
async function askForPhrases(
  provider: ChatProvider,
  messages: ChatMessage[],
  options: ChatOptions,
): Promise<{ result: ChatResult; parsed: Phrase[] }> {
  const result = await provider.chat(messages, options);
  if (result.finishReason === 'length') {
    throw new ProviderError('bad-response', uiText().details.cutOff);
  }
  return { result, parsed: parsePhraseAnswer(result.text) };
}

/**
 * GPT-6 Luna sometimes misspells the word it was asked about ("wording" for
 * "ingeleverd") while its meaning is right: the clicked word is marked then.
 */
function onClickedWord(text: string, phrase: Phrase, focus: number | undefined): Phrase {
  const word = focus === undefined ? undefined : wordAt(text, focus)?.word;
  return !word || findParts(tokenize(text), phrase.parts) ? phrase : { ...phrase, parts: [word] };
}

/**
 * The list for the whole paragraph can miss the very word the reader clicked,
 * although the prompt asks for it. One short request about that word alone
 * then follows. When it fails, the rest of the list is still shown.
 */
async function askForClicked(
  provider: ChatProvider,
  text: string,
  options: PhraseOptions,
  answer: PhraseResult,
  already: LocatedPhrase[],
): Promise<PhraseResult> {
  const { focus } = options;
  if (focus === undefined || !wordAt(text, focus)) return answer;
  const known = [...already, ...answer.phrases];
  const clicked = tokenize(text).findIndex((token) => focus >= token.start && focus < token.end);
  if (known.some((phrase) => phrase.tokens.includes(clicked))) return answer;
  try {
    const more = await analyzePhrases(provider, text, { ...options, scope: 'clicked' }, known);
    return {
      ...answer,
      phrases: [...answer.phrases, ...more.phrases],
      dropped: answer.dropped + more.dropped,
      usage: addUsage(answer.usage, more.usage),
      requests: answer.requests + more.requests,
      ...(more.splitVerb && { splitVerb: more.splitVerb }),
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return answer;
  }
}

/**
 * The model was told about a particle later in the clause ("loopt ... voor")
 * but its phrase leaves it out. Small models often do, and then give the
 * meaning of the bare verb ("runs"). One short question decides it.
 */
async function checkSplitVerb(
  provider: ChatProvider,
  text: string,
  options: PhraseOptions,
  answer: PhraseResult,
  already: LocatedPhrase[],
): Promise<PhraseResult> {
  const phrase = answer.phrases[0];
  if (!phrase || options.focus === undefined) return answer;
  const particle = findSplitParticle(text, options.focus, options.language);
  const focus = options.focus;
  const clicked = tokenize(text).findIndex((token) => focus >= token.start && focus < token.end);
  if (!particle || !phrase.tokens.includes(clicked) || phrase.tokens.includes(particle.index)) return answer;
  if (already.some((other) => other.tokens.includes(particle.index))) return answer;

  const verb = wordAt(text, focus)?.word ?? '';
  const lines = [`Sentence: "${sentenceAt(text, focus)}"`, `Verb: "${verb}"`, `Later word: "${particle.word}"`];
  // The whole verb, from the model's own dictionary form ("lopen" → "voorlopen"): a small
  // model knows the word "voorlopen" better than it sees it in "loopt … voor".
  const whole = wholeVerb(particle.word, phrase.lemma, options.language);
  if (whole) lines.push(`Whole verb: "${whole}"`);
  // Page words without page-text markers, like the lines after the text (see buildPhraseMessages).
  if (isGptClickedPrompt(options.clickedVersion)) lines.push('', helpLanguageLine(options.helpLanguage));
  const user = stripPageTextMarkers(lines.join('\n'));
  const result = await provider.chat(
    [
      { role: 'system', content: SPLIT_VERB_CHECK_PROMPT_V1(options) },
      { role: 'user', content: user },
    ],
    {
      maxTokens: MAX_SPLIT_CHECK_TOKENS,
      temperature: TEMPERATURE,
      responseFormat: 'json',
      signal: options.signal,
      priority: options.priority,
    },
  );
  const usage = addUsage(answer.usage, result.usage);
  const checked = { ...answer, usage, requests: answer.requests + 1 };
  const verdict = parseSplitVerbAnswer(result.text);
  if (verdict === null) return { ...checked, splitVerb: 'unusable' };
  if (!verdict.separable) return { ...checked, splitVerb: 'apart' };
  const joined: LocatedPhrase = {
    ...withTokens(text, phrase, [...phrase.tokens, particle.index]),
    parts: [...phrase.parts, particle.word],
    lemma: verdict.lemma || `${particle.word}${phrase.lemma}`,
    meaning: verdict.meaning,
    explanation: verdict.explanation,
  };
  return { ...checked, phrases: [joined, ...answer.phrases.slice(1)], splitVerb: 'joined' };
}

/** The particle written before a one-word dictionary form, unless it is already there. */
export function wholeVerb(particle: string, lemma: string, language: PageLanguage): string | null {
  const words = lemma.trim().toLocaleLowerCase(language).split(/\s+/);
  const verb = words[0];
  const lower = particle.toLocaleLowerCase(language);
  if (words.length !== 1 || !verb || !/^\p{L}+$/u.test(verb) || verb.startsWith(lower)) return null;
  return lower + verb;
}

/** {"separable":false}, or true with a meaning; null when the answer cannot be used. */
export function parseSplitVerbAnswer(
  raw: string,
): { separable: false } | { separable: true; lemma: string; meaning: string; explanation: string } | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!isRecord(json) || typeof json.separable !== 'boolean') return null;
  if (!json.separable) return { separable: false };
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const meaning = text(json.meaning);
  if (meaning === '' || !fitsPhraseHelp(meaning, json.explanation)) return null;
  return { separable: true, lemma: text(json.lemma), meaning, explanation: text(json.explanation) };
}

function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!a || !b) return a ?? b;
  const cost = a.costUsd !== undefined || b.costUsd !== undefined ? (a.costUsd ?? 0) + (b.costUsd ?? 0) : undefined;
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(cost !== undefined ? { costUsd: cost } : {}),
  };
}

/** Longest meaning and explanation that are still phrase help. */
export const MAX_MEANING_CHARS = 120;
export const MAX_EXPLANATION_CHARS = 400;

function fitsPhraseHelp(meaning: unknown, explanation: unknown): boolean {
  return (
    typeof meaning === 'string' &&
    meaning.trim().length <= MAX_MEANING_CHARS &&
    (typeof explanation !== 'string' || explanation.trim().length <= MAX_EXPLANATION_CHARS)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
