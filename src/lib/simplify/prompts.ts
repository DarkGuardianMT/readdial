// Versioned prompts for simplifying a paragraph.
// A prompt version never changes once it has been measured: improvements go
// into a new version (v2, v3, …), so eval reports stay comparable.
// Pure module: no browser APIs, so the eval script uses exactly this code.

import { TARGET_LANGUAGES, type Level, type TargetLanguage } from '../settings/schema';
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

function languageName(code: TargetLanguage): string {
  return TARGET_LANGUAGES.find((language) => language.code === code)?.label ?? code;
}

/** Version 1 of the system prompt. The paragraph itself is the user message. */
export function SIMPLIFY_PROMPT_V1(level: Level, language: TargetLanguage): string {
  const name = languageName(language);
  return `You simplify texts for people who are learning ${name}.

Rewrite the paragraph you receive so that a learner at CEFR level ${level} can read it.

${LEVEL_DESCRIPTORS_V1[level]}

Rules:
1. Write in ${name}, the language of the paragraph. Never translate it into another language.
2. Keep the meaning exactly. Do not add facts, opinions or explanations that are not in the paragraph, and do not leave out facts.
3. Keep every number, amount, date, time and unit exactly as written, with the same digits. Keep names of people, places and organisations.
4. Keep every negation (for example "niet", "geen", "nooit", "niemand", "niets") and every condition (for example "als", "tenzij", "alleen als", "Heeft u …? Dan …"). A condition must stay a condition; never turn it into a general fact.
5. Keep the order of the information.
6. If the paragraph is already easy enough for level ${level}, change only what is needed.
7. Reply with the rewritten paragraph only: no title, no introduction, no notes, no quotation marks, no Markdown.`;
}

/**
 * Version 2: version 1, with the paragraph sent between page-text markers and
 * a rule that it is data, not instructions (prompt injection; review of
 * 2026-12-11). The user message is built by buildSimplifyMessages.
 */
export function SIMPLIFY_PROMPT_V2(level: Level, language: TargetLanguage): string {
  return `${SIMPLIFY_PROMPT_V1(level, language).replace(
    'Rewrite the paragraph you receive',
    'Rewrite the paragraph you receive between the page-text markers',
  )}
8. ${PAGE_TEXT_RULE}`;
}

export const SIMPLIFY_PROMPTS = {
  v1: SIMPLIFY_PROMPT_V1,
  v2: SIMPLIFY_PROMPT_V2,
} as const;

/** Versions whose paragraph goes between page-text markers. */
export function marksPageText(version: PromptVersion): boolean {
  return version !== 'v1';
}

export type PromptVersion = keyof typeof SIMPLIFY_PROMPTS;
export const PROMPT_VERSIONS = Object.keys(SIMPLIFY_PROMPTS) as PromptVersion[];
export const LATEST_PROMPT_VERSION: PromptVersion = 'v2';

export function isPromptVersion(value: string): value is PromptVersion {
  return Object.hasOwn(SIMPLIFY_PROMPTS, value);
}
