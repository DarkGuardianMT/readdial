// Simplifies one paragraph with any ChatProvider.
// Pure module: the side panel and the eval script call the same function.

import { ProviderError, type ChatMessage, type ChatProvider, type Usage, type ChatPriority } from '../providers/types';
import type { Level, TargetLanguage } from '../settings/schema';
import { LATEST_PROMPT_VERSION, SIMPLIFY_PROMPTS, type PromptVersion } from './prompts';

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
  usage?: Usage;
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
  const prompt = SIMPLIFY_PROMPTS[options.promptVersion ?? LATEST_PROMPT_VERSION];
  return [
    { role: 'system', content: prompt(options.level, options.language) },
    { role: 'user', content: text },
  ];
}

/**
 * Removes wrappers that models sometimes add despite the instructions:
 * code fences and quotation marks around the whole answer.
 */
export function cleanModelOutput(raw: string): string {
  let text = raw.trim();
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
  const result = await provider.chat(buildSimplifyMessages(text, { ...options, promptVersion }), {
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
  return { text: simplified, model: result.model, promptVersion, usage: result.usage };
}
