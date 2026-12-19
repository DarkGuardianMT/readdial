// The language of ReadDial's own buttons and notes: the reader's "Explain words
// in" language (settings.helpLanguage), so a reader who gets help in Turkish
// also gets the interface in Turkish. The page text itself is never translated.
//
// Each part of the extension (side panel, small window, page script, service
// worker) sets the language once it has read the settings, and again when they
// change. Code outside React reads the words with uiText(); React components use
// the side panel's context (see src/entrypoints/sidepanel/ui-text.tsx).

import type { HelpLanguage } from '@/lib/settings/schema';
import { en, type UiText } from './en';
import { tr } from './tr';

export type { UiText } from './en';

const TEXTS: Record<HelpLanguage, UiText> = { en, tr };

let current: HelpLanguage = 'en';

/** The words in `language`, or in the language set last. */
export function uiText(language: HelpLanguage = current): UiText {
  return TEXTS[language] ?? en;
}

export function setUiLanguage(language: HelpLanguage): void {
  if (language in TEXTS) current = language;
}

export function uiLanguage(): HelpLanguage {
  return current;
}

/** "Dutch and English", "Dutch, English and German", in the words of `t`. */
export function listOf(t: UiText, items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${t.and} ${items[items.length - 1]}`;
}
