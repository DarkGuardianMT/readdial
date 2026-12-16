// Simplifies one paragraph with any ChatProvider.
// Pure module: the side panel and the eval script call the same function.

import { ProviderError, type ChatMessage, type ChatProvider, type Usage, type ChatPriority } from '../providers/types';
import type { Level, TargetLanguage } from '../settings/schema';
import { guessLanguage } from '../extract/language';
import { asPageText, stripPageTextMarkers } from '../untrusted';
import { numberProblem } from './numbers';
import { LATEST_PROMPT_VERSION, marksPageText, SIMPLIFY_PROMPTS, type PromptVersion } from './prompts';

export interface SimplifyOptions {
  level: Level;
  language: TargetLanguage;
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
  /** The first answer left out most of the paragraph or got a number wrong; this is the second one. */
  askedAgain?: true;
}

// Room for the answer. A simplified paragraph is usually about as long as the
// original, but models that "think" first spend tokens before answering, and
// running out cuts the answer off. Only the tokens actually used are billed.
const MAX_OUTPUT_TOKENS = 4096;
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
  const first = await askForAnswer(provider, messages, options);
  // A model sometimes drops most of a paragraph instead of simplifying it, above
  // all at A2, or changes a number. It gets one more try; when that goes wrong
  // too, it is an error below and the reader sees the original.
  const note = secondTryNote(text, first.text);
  const askAgain = note !== null;
  const result = askAgain ? await askForAnswer(provider, withNote(messages, note), options) : first;
  const problem = answerProblem(text, result.text);
  if (problem) throw new ProviderError('bad-response', problem);
  return {
    text: result.text,
    model: result.model,
    promptVersion,
    usage: askAgain ? addUsage(first.usage, result.usage) : result.usage,
    ...(askAgain ? { askedAgain: true as const } : {}),
  };
}

/** One request; resolves to a complete, cleaned answer that is not empty. */
async function askForAnswer(
  provider: ChatProvider,
  messages: ChatMessage[],
  options: SimplifyOptions,
): Promise<{ text: string; model: string; usage?: Usage }> {
  const result = await provider.chat(messages, {
    maxTokens: MAX_OUTPUT_TOKENS,
    temperature: TEMPERATURE,
    onText: options.onText,
    signal: options.signal,
    priority: options.priority,
  });
  // A cut-off answer looks like a normal one but leaves out the rest of the
  // paragraph, so it must never be shown as the simplified text.
  if (result.finishReason === 'length') {
    throw new ProviderError('bad-response', 'The answer was cut off before the end. Try again or pick another model.');
  }
  const simplified = cleanModelOutput(result.text);
  if (simplified === '') {
    throw new ProviderError('bad-response', 'The model sent an empty answer.');
  }
  return { text: simplified, model: result.model, usage: result.usage };
}

const COMPLETENESS_NOTE =
  'Your last answer left out most of the paragraph. Simplify every sentence of it and keep every fact. Use as many short sentences as you need: the text may become as long as the original.';

/** What to tell the model when its first answer is not good enough, or null when it is. */
function secondTryNote(original: string, simplified: string): string | null {
  if (leavesOutMost(original, simplified)) return COMPLETENESS_NOTE;
  // Only numbers and number words from the answer are quoted, no other text.
  const wrong = numberProblem(original, simplified);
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
const WEB_ADDRESS = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;

/**
 * Why a simplified paragraph must not be shown, or null. The page text may
 * have talked the model into writing something else (prompt injection), or
 * the model went wrong on its own: either way the reader sees the original
 * and a Retry button instead. Pure, unit-tested.
 */
export function answerProblem(original: string, simplified: string): string | null {
  const from = guessLanguage(original);
  const to = guessLanguage(simplified);
  if (from && to && from.language !== to.language) {
    return 'The model answered in another language than the paragraph, so its answer is not shown.';
  }
  if (simplified.length > original.length * MAX_LENGTH_FACTOR + LENGTH_ALLOWANCE) {
    return 'The answer was much longer than the paragraph, so it is not shown.';
  }
  if (leavesOutMost(original, simplified)) {
    return 'The answer left out most of the paragraph, so it is not shown.';
  }
  const wrongNumber = numberProblem(original, simplified);
  if (wrongNumber) return `The model got a number wrong (${wrongNumber}), so its answer is not shown.`;
  const known = new Set((original.match(WEB_ADDRESS) ?? []).map((address) => address.toLowerCase()));
  if ((simplified.match(WEB_ADDRESS) ?? []).some((address) => !known.has(address.toLowerCase()))) {
    return 'The answer has a web address that is not in the paragraph, so it is not shown.';
  }
  return null;
}
