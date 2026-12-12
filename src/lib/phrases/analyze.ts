// Phrase help: asks a model which words and phrases in one paragraph a reader
// may not know, checks the JSON it sends back and finds the phrases in the text.
// Pure module: the side panel and the eval script call the same function.

import { ProviderError, type ChatMessage, type ChatPriority, type ChatProvider, type Usage } from '../providers/types';
import type { HelpLanguage, Level, TargetLanguage } from '../settings/schema';
import { locatePhrases, sentenceAt, wordAt, type Located } from './locate';
import {
  CLICKED_PHRASE_PROMPT_V1,
  CLICKED_WORD_MARKER,
  SENTENCE_TRANSLATION_MARKER,
  LATEST_PHRASE_PROMPT_VERSION,
  PHRASE_PROMPTS,
  type PhrasePromptVersion,
} from './prompts';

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
  language: TargetLanguage;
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
}

// A list of 12 phrases is about 1 000 tokens; models that think first need more.
const MAX_OUTPUT_TOKENS = 4096;
// One phrase is under 100 tokens.
const MAX_CLICKED_OUTPUT_TOKENS = 512;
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
  options: Pick<PhraseOptions, 'level' | 'language' | 'helpLanguage' | 'focus' | 'scope' | 'sentenceTranslation' | 'promptVersion'>,
): ChatMessage[] {
  const clicked = options.scope === 'clicked' && options.focus !== undefined;
  const prompt = clicked ? CLICKED_PHRASE_PROMPT_V1 : PHRASE_PROMPTS[options.promptVersion ?? LATEST_PHRASE_PROMPT_VERSION];
  let user = text;
  const word = options.focus !== undefined ? wordAt(text, options.focus) : undefined;
  if (word && options.focus !== undefined) {
    user += `\n\n${CLICKED_WORD_MARKER} "${word.word}" in "${sentenceAt(text, options.focus)}"`;
  }
  const withTranslation = clicked && word !== undefined && Boolean(options.sentenceTranslation);
  if (withTranslation) user += `\n${SENTENCE_TRANSLATION_MARKER} "${options.sentenceTranslation}"`;
  return [
    { role: 'system', content: prompt({ ...options, withTranslation }) },
    { role: 'user', content: user },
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
    throw new ProviderError('bad-response', 'The model did not send a phrase list.');
  }
  const phrases: Phrase[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const parts = Array.isArray(entry.parts)
      ? entry.parts.filter((part): part is string => typeof part === 'string' && part.trim() !== '').map((part) => part.trim())
      : [];
    const { lemma, meaning, explanation } = entry;
    if (parts.length === 0 || typeof meaning !== 'string' || meaning.trim() === '') continue;
    phrases.push({
      parts,
      lemma: typeof lemma === 'string' ? lemma.trim() : parts.join(' '),
      meaning: meaning.trim(),
      explanation: typeof explanation === 'string' ? explanation.trim() : '',
    });
  }
  return phrases;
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
  const result = await provider.chat(buildPhraseMessages(text, { ...options, promptVersion }), {
    maxTokens: clicked ? MAX_CLICKED_OUTPUT_TOKENS : MAX_OUTPUT_TOKENS,
    temperature: TEMPERATURE,
    responseFormat: 'json',
    jsonSchema: PHRASE_SCHEMA,
    signal: options.signal,
    priority: options.priority,
  });
  if (result.finishReason === 'length') {
    throw new ProviderError('bad-response', 'The answer was cut off before the end. Try again or pick another model.');
  }
  const parsed = parsePhraseAnswer(result.text);
  const phrases = clicked ? parsed.slice(0, 1) : parsed;
  const located = locatePhrases(text, phrases, already, options.focus);
  return {
    phrases: located,
    dropped: phrases.length - located.length,
    model: result.model,
    promptVersion,
    usage: result.usage,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
