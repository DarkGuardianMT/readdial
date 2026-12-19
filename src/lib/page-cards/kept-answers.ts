// Simplified texts kept in storage.session (in memory, gone when Chrome
// closes): written by the help on the page without the side panel
// (background-cards.ts), read there and by the side panel, which shows a
// paragraph the small window already did without asking the model again.

import { storage } from 'wxt/utils/storage';
import { normalizeWhitespace } from '../extract/paragraphs';
import { activeModelKey, type ReadingSettings } from '../settings/schema';
import { promptVersionFor } from '../simplify/prompts';

/** Simplified texts, oldest first: [key, text]. */
export const answersItem = storage.defineItem<[string, string][]>('session:pageCardAnswers', { fallback: [] });

/** Answers depend on the language, the level, the model and the prompt; the site is kept so Forget can drop them. */
export function answerKey(settings: ReadingSettings, site: string, text: string): string {
  const run = `${settings.language}|${settings.level}|${activeModelKey(settings)}|${promptVersionFor(settings.provider)}`;
  return `${run}\n${site}\n${normalizeWhitespace(text)}`;
}

/** The simplified text kept for this text, or null. */
export async function keptAnswer(settings: ReadingSettings, site: string, text: string): Promise<string | null> {
  const key = answerKey(settings, site, text);
  return (await answersItem.getValue()).find(([entry]) => entry === key)?.[1] ?? null;
}
