// Four ways to explain one clicked word with a small local model, which finds
// the phrase well in Dutch but writes Turkish badly, and Chrome's Translator,
// which translates whole sentences well but single words badly:
//
// - "model":    the model writes the meaning in the help language (today).
// - "english":  the model writes in English; Chrome translates that.
// - "hint":     the model also gets Chrome's translation of the sentence.
// - "combined": the model writes in English; Chrome translates the meaning and
//               the sentence. When the translated meaning is also in the
//               translated sentence, it is used; otherwise the model picks
//               the meaning from the candidates in a second, short request.
//
// On the dev data (reports/2026-12-12-clicked-word-B1-tr.md) "combined" was
// best, so the panel uses it with a local model; the eval page compares all four.
// When Chrome's Translator cannot be used, every way falls back to "model".
// Pure module: the provider and the translator are passed in.

import type { ChatPriority, ChatProvider, Usage } from '../providers/types';
import type { HelpLanguage, Level, TargetLanguage } from '../settings/schema';
import { analyzePhrases, MAX_MEANING_CHARS, type LocatedPhrase, type PhraseOptions } from './analyze';
import { sentenceAt } from './locate';
import { PICK_MEANING_PROMPT_V1 } from './prompts';
import { stripPageTextMarkers } from '../untrusted';

export const CLICKED_WAYS = ['model', 'english', 'hint', 'combined'] as const;
export type ClickedWay = (typeof CLICKED_WAYS)[number];

/** Chrome's Translator, or a stand-in in tests. Languages are codes such as "nl", "en", "tr". */
export type TranslateText = (text: string, from: string, to: string) => Promise<string>;

export interface ClickedOptions {
  level: Level;
  language: TargetLanguage;
  helpLanguage: HelpLanguage;
  /** See PhraseOptions. */
  showPlace?: boolean;
  signal?: AbortSignal;
  priority?: ChatPriority;
}

export interface ClickedResult {
  /** The phrase with the clicked word, with meaning and explanation in the help language. */
  phrase: LocatedPhrase | null;
  /** What each step gave, to see later where a wrong answer came from. */
  steps: {
    /** The model's own answer before any translation. */
    model?: { meaning: string; explanation: string };
    sentenceTranslation?: string;
    /** "combined": the English meaning, translated. */
    candidate?: string;
    /** "combined": the candidate was found in the translated sentence. */
    agreed?: boolean;
    /** "combined": the model's choice when they did not agree. */
    picked?: string;
    /** A left-out separable particle was checked in an extra request (see PhraseResult). */
    splitVerb?: 'joined' | 'apart' | 'unusable';
  };
  /** Model requests, for the time a click takes. */
  requests: number;
  usage?: Usage;
}

function split(result: { splitVerb?: 'joined' | 'apart' | 'unusable' }): Pick<ClickedResult['steps'], 'splitVerb'> {
  return result.splitVerb ? { splitVerb: result.splitVerb } : {};
}

/** The translator failed (not available, languages not downloaded): not the model's fault. */
class TranslationFailed extends Error {}

/** `translate`, but its failures are marked, so the caller can fall back. */
function marked(translate: TranslateText): TranslateText {
  return async (text, from, to) => {
    try {
      return await translate(text, from, to);
    } catch (error) {
      throw new TranslationFailed(error instanceof Error ? error.message : String(error));
    }
  };
}

export async function explainClicked(
  provider: ChatProvider,
  translate: TranslateText,
  text: string,
  focus: number,
  way: ClickedWay,
  options: ClickedOptions,
): Promise<ClickedResult> {
  try {
    return await explainWith(provider, marked(translate), text, focus, way, options);
  } catch (error) {
    if (!(error instanceof TranslationFailed) || options.signal?.aborted) throw error;
    // Without a translator the model writes the help language itself.
    const result = await explainWith(provider, translate, text, focus, 'model', options);
    return { ...result, requests: result.requests + 1 };
  }
}

async function explainWith(
  provider: ChatProvider,
  translate: TranslateText,
  text: string,
  focus: number,
  way: ClickedWay,
  options: ClickedOptions,
): Promise<ClickedResult> {
  const { level, language, helpLanguage, showPlace, signal, priority } = options;
  const base = { level, language, helpLanguage, focus, scope: 'clicked' as const, showPlace, signal, priority };
  const sentence = sentenceAt(text, focus);
  // English help needs no translation at all.
  if (way === 'model' || helpLanguage === 'en') {
    const result = await analyzePhrases(provider, text, base);
    return { phrase: result.phrases[0] ?? null, steps: split(result), requests: result.requests, usage: result.usage };
  }

  if (way === 'hint') {
    const sentenceTranslation = await translate(sentence, language, helpLanguage);
    const result = await analyzePhrases(provider, text, { ...base, sentenceTranslation });
    return {
      phrase: result.phrases[0] ?? null,
      steps: { sentenceTranslation, ...split(result) },
      requests: result.requests,
      usage: result.usage,
    };
  }

  const english = await analyzePhrases(provider, text, { ...base, helpLanguage: 'en' });
  const found = english.phrases[0];
  if (!found) return { phrase: null, steps: split(english), requests: english.requests, usage: english.usage };
  const model = { meaning: found.meaning, explanation: found.explanation };
  const [meaning, explanation] = await Promise.all([
    translate(found.meaning, 'en', helpLanguage),
    found.explanation ? translate(found.explanation, 'en', helpLanguage) : Promise.resolve(''),
  ]);
  if (way === 'english') {
    return { phrase: { ...found, meaning, explanation }, steps: { model, ...split(english) }, requests: english.requests, usage: english.usage };
  }

  const sentenceTranslation = await translate(sentence, language, helpLanguage);
  const agreed = sharesWord(meaning, sentenceTranslation);
  const steps: ClickedResult['steps'] = { model, sentenceTranslation, candidate: meaning, agreed, ...split(english) };
  if (agreed) return { phrase: { ...found, meaning, explanation }, steps, requests: english.requests, usage: english.usage };

  const picked = await pickMeaning(provider, { sentence, sentenceTranslation, phrase: found, candidate: meaning }, options);
  return {
    phrase: { ...found, meaning: picked || meaning, explanation },
    steps: { ...steps, picked },
    requests: english.requests + 1,
    usage: english.usage,
  };
}

/**
 * Every phrase of a paragraph, with the model writing English and Chrome
 * translating meanings and explanations ("english" for a whole paragraph).
 * Phrases in `already` are left out. Rejects when the translator fails.
 */
export async function analyzeViaEnglish(
  provider: ChatProvider,
  translate: TranslateText,
  text: string,
  options: Omit<PhraseOptions, 'scope' | 'sentenceTranslation'>,
  already: LocatedPhrase[] = [],
): Promise<LocatedPhrase[]> {
  const { helpLanguage } = options;
  const result = await analyzePhrases(provider, text, { ...options, helpLanguage: 'en' }, already);
  if (helpLanguage === 'en') return result.phrases;
  return Promise.all(
    result.phrases.map(async (phrase) => {
      const [meaning, explanation] = await Promise.all([
        translate(phrase.meaning, 'en', helpLanguage),
        phrase.explanation ? translate(phrase.explanation, 'en', helpLanguage) : Promise.resolve(''),
      ]);
      return { ...phrase, meaning, explanation };
    }),
  );
}

/** Asks the model to choose a meaning; empty when the answer is unusable. */
async function pickMeaning(
  provider: ChatProvider,
  input: { sentence: string; sentenceTranslation: string; phrase: LocatedPhrase; candidate: string },
  { helpLanguage, signal, priority }: ClickedOptions,
): Promise<string> {
  // Words from the page and from translations of it: no page-text markers among them.
  const user = stripPageTextMarkers(
    [
      `Sentence: "${input.sentence}"`,
      `Machine translation: "${input.sentenceTranslation}"`,
      `Phrase: "${input.phrase.parts.join(' … ')}" (${input.phrase.lemma}), in English: "${input.phrase.meaning}"`,
      `Candidate: "${input.candidate}"`,
    ].join('\n'),
  );
  const result = await provider.chat(
    [
      { role: 'system', content: PICK_MEANING_PROMPT_V1({ helpLanguage }) },
      { role: 'user', content: user },
    ],
    {
      maxTokens: 128,
      temperature: 0.2,
      responseFormat: 'json',
      jsonSchema: { type: 'object', properties: { meaning: { type: 'string' } }, required: ['meaning'] },
      signal,
      priority,
    },
  );
  try {
    const json: unknown = JSON.parse(result.text.slice(result.text.indexOf('{'), result.text.lastIndexOf('}') + 1));
    const meaning = typeof json === 'object' && json !== null ? (json as { meaning?: unknown }).meaning : undefined;
    // A meaning is a few words; anything longer is not one (the caller keeps its candidate).
    return typeof meaning === 'string' && meaning.trim().length <= MAX_MEANING_CHARS ? meaning.trim() : '';
  } catch {
    return '';
  }
}

const words = (text: string) => text.toLocaleLowerCase('tr').match(/\p{L}+/gu) ?? [];

/**
 * True when a word of `meaning` and a word of `sentence` start the same way:
 * Turkish adds endings ("peçete", "peçeteler", "peçeteyi"), so whole words
 * rarely match. Short words must match exactly; longer ones on 5 letters.
 */
export function sharesWord(meaning: string, sentence: string): boolean {
  const inSentence = words(sentence);
  return words(meaning).some((word) => {
    if (word.length < 4) return false;
    const stem = word.slice(0, Math.min(5, word.length));
    return inSentence.some((other) => (word.length < 5 ? other === word : other.startsWith(stem)));
  });
}
