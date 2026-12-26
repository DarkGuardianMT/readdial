// The tab that opens once, when ReadDial is installed (see background.ts).
// Chrome opens a side panel only after a click, so this page has the button
// that opens it, and says how to pin ReadDial's button to the toolbar.

import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { openTabPanel } from '@/lib/panel-tab';
import { useSettings } from '../sidepanel/hooks/useSettings';
import { useTheme } from '../sidepanel/hooks/useTheme';
import { UiTextProvider, useUiText } from '../sidepanel/ui-text';

export function Welcome() {
  const state = useSettings();
  // A new install's help language follows the browser (see withDefaults).
  const language = state.status === 'ready' ? state.settings.helpLanguage : 'en';
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useTheme(state.status === 'ready' ? state.settings.theme : 'auto');
  if (state.status !== 'ready') return null;
  return (
    <UiTextProvider language={language}>
      <WelcomePage />
    </UiTextProvider>
  );
}

function WelcomePage() {
  const t = useUiText();
  // Known before the click: the panel must open straight from it.
  const [tabId, setTabId] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    document.title = t.welcome.title;
  }, [t]);
  useEffect(() => {
    browser.tabs.getCurrent().then(
      (tab) => setTabId(tab?.id ?? null),
      () => setTabId(null),
    );
  }, []);

  function openPanel() {
    if (tabId === null) {
      setFailed(true);
      return;
    }
    openTabPanel(tabId).catch(() => setFailed(true));
  }

  return (
    <main className="welcome">
      <h1>{t.welcome.title}</h1>
      <p className="welcome-lead">{t.welcome.lead}</p>
      <ol className="welcome-steps">
        <li>
          <strong>{t.welcome.pinTitle}</strong> {t.welcome.pinText}
        </li>
        <li>
          <strong>{t.welcome.setupTitle}</strong> {t.welcome.setupText}
        </li>
        <li>
          <strong>{t.welcome.readTitle}</strong> {t.welcome.readText}
        </li>
      </ol>
      <button type="button" className="button" onClick={openPanel}>
        {t.welcome.start}
      </button>
      {failed && <p className="hint welcome-fallback">{t.welcome.noPanel}</p>}
    </main>
  );
}
