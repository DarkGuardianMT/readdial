// Simplified texts kept in storage.session (in memory, gone when Chrome
// closes), at most MAX_ANSWERS for all tabs together, each with its site so
// Forget can drop the cloud's. Written by the help on the page without the
// side panel (background-cards.ts) and by the side panel (useSimplification),
// read by both: the side panel shows a paragraph the small window already did
// without asking the model again, and when the panel closes the cards on the
// page go on without it and show what the panel did (19 Dec 2026).

import { storage } from 'wxt/utils/storage';
import { normalizeWhitespace } from '../extract/paragraphs';
import { atomically } from '../settings/atomic';
import { activeModelKey, type ReadingSettings } from '../settings/schema';
import { promptVersionFor } from '../simplify/prompts';

/** Simplified texts, oldest first: [key, text]. */
export const answersItem = storage.defineItem<[string, string][]>('session:pageCardAnswers', { fallback: [] });

/** How many simplified texts, and how many texts' phrases, are kept, for all tabs together. */
export const MAX_ANSWERS = 200;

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

/** Adds an answer as the newest one, keeping at most `max`. */
export function rememberAnswer<T>(answers: [string, T][], key: string, value: T, max = MAX_ANSWERS): [string, T][] {
  const next = answers.filter(([known]) => known !== key);
  next.push([key, value]);
  return next.slice(Math.max(0, next.length - max));
}

/** Keeps the simplified text of `text`, as the newest answer. */
export function keepAnswer(settings: ReadingSettings, site: string, text: string, simplified: string): Promise<void> {
  const key = answerKey(settings, site, text);
  return atomically('pageCardAnswers', async () =>
    answersItem.setValue(rememberAnswer(await answersItem.getValue(), key, simplified)),
  );
}
