import { createContext, useContext, type ReactNode } from 'react';
import { setUiLanguage, uiText, type UiText } from '@/lib/i18n';
import type { HelpLanguage } from '@/lib/settings/schema';

const UiTextContext = createContext<UiText>(uiText('en'));

/**
 * Gives the components below the words in the reader's language. A change of
 * "Explain words in" shows at once, in every component that uses them.
 */
export function UiTextProvider({ language, children }: { language: HelpLanguage; children: ReactNode }) {
  // Code outside React (error messages, card labels) reads the same language.
  setUiLanguage(language);
  return <UiTextContext.Provider value={uiText(language)}>{children}</UiTextContext.Provider>;
}

export function useUiText(): UiText {
  return useContext(UiTextContext);
}
