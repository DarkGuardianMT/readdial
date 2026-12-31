// Simplifies one paragraph with any ChatProvider.
// Pure module: the side panel and the eval script call the same function.

import { ProviderError, type ChatMessage, type ChatProvider, type Usage, type ChatPriority } from '../providers/types';
import type { Level, PageLanguage } from '../settings/schema';
import { guessLanguage } from '../extract/language';
import { asPageText, stripPageTextMarkers } from '../untrusted';
import { numberProblem } from './numbers';
import { LATEST_PROMPT_VERSION, marksPageText, SIMPLIFY_PROMPTS, type PromptVersion } from './prompts';
import { uiText } from '../i18n';

export interface SimplifyOptions {
  level: Level;
  language: PageLanguage;
  promptVersion?: PromptVersion;
  /** Called with the text so far, when the provider can stream. */
  onText?: (text: string) => void;
  signal?: AbortSignal;
  /** "background" for paragraphs simplified ahead of time; see ChatOptions. */
  priority?: ChatPriority;
}

export interface SimplifyResult {
  text: string;
  model: string;
  promptVersion: PromptVersion;
  /** Of both requests, when the model was asked again. */
  usage?: Usage;
  /** The first answer was cut off, left out most of the paragraph or got a number wrong; this is the second one. */
  askedAgain?: true;
}

// Room for the answer. A simplified paragraph is usually about as long as the
// original, but models that "think" first spend tokens before answering, and
// running out cuts the answer off. Only the tokens actually used are billed.
const MAX_OUTPUT_TOKENS = 4096;
/**
 * A model on this device never thinks first, and a small one sometimes repeats
 * itself until it is stopped, while every other paragraph waits (55 seconds,
 * Qwen3.5 2B on an RTX 4050). So it gets room for the longest answer that would
 * be shown, and no more. In 321 recorded local answers a token was 2.4
 * characters or more.
 */
const MIN_CHARS_PER_TOKEN = 2;
// Low but not zero: stable answers that still read naturally.
const TEMPERATURE = 0.2;

export function buildSimplifyMessages(
  text: string,
  options: Pick<SimplifyOptions, 'level' | 'language' | 'promptVersion'>,
): ChatMessage[] {
  const version = options.promptVersion ?? LATEST_PROMPT_VERSION;
  const prompt = SIMPLIFY_PROMPTS[version];
  return [
    { role: 'system', content: prompt(options.level, options.language) },
    { role: 'user', content: marksPageText(version) ? asPageText(text) : text },
  ];
}

/**
 * Removes wrappers that models sometimes add despite the instructions:
 * code fences and quotation marks around the whole answer.
 */
export function cleanModelOutput(raw: string): string {
  let text = stripPageTextMarkers(raw).trim();
  const fence = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(text);
  if (fence?.[1] !== undefined) text = fence[1].trim();
  const quotes: [string, string][] = [
    ['"', '"'],
    ['“', '”'],
    ['„', '”'],
    ["'", "'"],
  ];
  for (const [open, close] of quotes) {
    const inner = text.slice(open.length, text.length - close.length);
    if (text.length > 2 && text.startsWith(open) && text.endsWith(close) && !inner.includes(open)) {
      text = inner.trim();
      break;
    }
  }
  return text;
}

export async function simplifyParagraph(
  provider: ChatProvider,
  text: string,
  options: SimplifyOptions,
): Promise<SimplifyResult> {
  const promptVersion = options.promptVersion ?? LATEST_PROMPT_VERSION;
  const messages = buildSimplifyMessages(text, { ...options, promptVersion });
  const maxTokens = maxOutputTokens(provider, text);
  const first = await askForAnswer(provider, messages, maxTokens, options);
  if (first.cutOff && provider.sendsTextOffDevice) throw cutOffError();
  // A model sometimes drops most of a paragraph instead of simplifying it, above
  // all at A2, or changes a number. It gets one more try; when that goes wrong
  // too, it is an error below and the reader sees the original. A model on this
  // device that was cut off most likely got stuck: it is asked the same once more.
  const note = first.cutOff ? null : secondTryNote(text, first.text, options.language);
  const askAgain = first.cutOff || note !== null;
  const result = askAgain
    ? await askForAnswer(provider, note === null ? messages : withNote(messages, note), maxTokens, options)
    : first;
  // A cut-off answer looks like a normal one but leaves out the rest of the
  // paragraph, so it must never be shown as the simplified text.
  if (result.cutOff) throw cutOffError();
  const problem = answerProblem(text, result.text, options.language);
  if (problem) throw new ProviderError('bad-response', problem);
  return {
    text: result.text,
    model: result.model,
    promptVersion,
    usage: askAgain ? addUsage(first.usage, result.usage) : result.usage,
    ...(askAgain ? { askedAgain: true as const } : {}),
  };
}

/** How long the answer for this paragraph may get before the model is stopped. */
function maxOutputTokens(provider: ChatProvider, original: string): number {
  if (provider.sendsTextOffDevice) return MAX_OUTPUT_TOKENS;
  return Math.min(Math.ceil(maxAnswerLength(original) / MIN_CHARS_PER_TOKEN), MAX_OUTPUT_TOKENS);
}

function cutOffError(): ProviderError {
  return new ProviderError('bad-response', uiText().details.cutOff);
}

/** One request; resolves to a cleaned answer that is not empty, or to one that was cut off. */
async function askForAnswer(
  provider: ChatProvider,
  messages: ChatMessage[],
  maxTokens: number,
  options: SimplifyOptions,
): Promise<{ text: string; model: string; usage?: Usage; cutOff: boolean }> {
  const result = await provider.chat(messages, {
    maxTokens,
    temperature: TEMPERATURE,
    onText: options.onText,
    signal: options.signal,
    priority: options.priority,
  });
  const cutOff = result.finishReason === 'length';
  const simplified = cleanModelOutput(result.text);
  if (simplified === '' && !cutOff) {
    throw new ProviderError('bad-response', uiText().details.emptyAnswer);
  }
  return { text: simplified, model: result.model, usage: result.usage, cutOff };
}

const COMPLETENESS_NOTE =
  'Your last answer left out most of the paragraph. Simplify every sentence of it and keep every fact. Use as many short sentences as you need: the text may become as long as the original.';

/** What to tell the model when its first answer is not good enough, or null when it is. */
function secondTryNote(original: string, simplified: string, language: PageLanguage): string | null {
  if (leavesOutMost(original, simplified)) return COMPLETENESS_NOTE;
  // Only numbers and number words from the answer are quoted, no other text.
  const wrong = numberProblem(original, simplified, language);
  if (wrong === null) return null;
  return `Your last answer got a number wrong: ${wrong}. Copy every number, year and amount from the paragraph exactly, with the same digits, and keep each one with the fact it belongs to.`;
}

/** Adds a note to the system prompt of the second request only; the measured prompt versions stay as they are. */
function withNote(messages: ChatMessage[], note: string): ChatMessage[] {
  return messages.map((message) =>
    message.role === 'system' ? { ...message, content: `${message.content}\n\n${note}` } : message,
  );
}

function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!a || !b) return a ?? b;
  const cost = a.costUsd === undefined && b.costUsd === undefined ? undefined : (a.costUsd ?? 0) + (b.costUsd ?? 0);
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(cost === undefined ? {} : { costUsd: cost }),
  };
}

/**
 * An answer shorter than this part of the paragraph has dropped facts, not
 * simplified them. Of the measured answers (23 paragraphs per model), the
 * shortest was 43% with the default local model (B1) and 70% with the default
 * cloud model (A2); the answer that led to this check was 17%.
 */
const MIN_LENGTH_FACTOR = 1 / 3;
/** A shorter paragraph can lose most of its characters without losing a fact. */
const MIN_LENGTH_FROM = 120;

/** Whether an answer is too short to still hold what the paragraph says. Pure. */
export function leavesOutMost(original: string, simplified: string): boolean {
  return original.length >= MIN_LENGTH_FROM && simplified.length < original.length * MIN_LENGTH_FACTOR;
}

/** Far longer than this is not a simplified paragraph. */
const MAX_LENGTH_FACTOR = 2;
const LENGTH_ALLOWANCE = 200;

/** The longest answer, in characters, that is shown for this paragraph. */
function maxAnswerLength(original: string): number {
  return original.length * MAX_LENGTH_FACTOR + LENGTH_ALLOWANCE;
}

const WEB_ADDRESS = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;

/**
 * Why a simplified paragraph must not be shown, or null. The page text may
 * have talked the model into writing something else (prompt injection), or
 * the model went wrong on its own: either way the reader sees the original
 * and a Retry button instead. Pure, unit-tested.
 */
export function answerProblem(original: string, simplified: string, language: PageLanguage): string | null {
  const from = guessLanguage(original);
  const to = guessLanguage(simplified);
  if (from && to && from.language !== to.language) {
    return uiText().details.answerLanguage;
  }
  if (simplified.length > maxAnswerLength(original)) {
    return uiText().details.answerLonger;
  }
  if (leavesOutMost(original, simplified)) {
    return uiText().details.answerShort;
  }
  const wrongNumber = numberProblem(original, simplified, language);
  if (wrongNumber) return uiText().details.answerNumber(wrongNumber);
  const known = new Set((original.match(WEB_ADDRESS) ?? []).map((address) => address.toLowerCase()));
  if ((simplified.match(WEB_ADDRESS) ?? []).some((address) => !known.has(address.toLowerCase()))) {
    return uiText().details.answerAddress;
  }
  return null;
}
