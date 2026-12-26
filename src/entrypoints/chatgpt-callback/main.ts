// Where OpenAI's sign-in page sends the browser back to (see
// src/lib/providers/chatgpt-connect.ts). It is on screen for a moment: it
// finishes the sign-in, goes back to the tab with the side panel, which says
// how it went, and closes itself.

import { browser } from 'wxt/browser';
import { setUiLanguage, uiText } from '@/lib/i18n';
import { completeSignIn } from '@/lib/providers/chatgpt-connect';
import { loadSettings } from '@/lib/settings/storage';
import '../sidepanel/style.css';
import './style.css';

const query = location.search.slice(1);
// The one-time code need not stay in the address bar or the history.
history.replaceState(null, '', location.pathname);

const note = document.getElementById('note') as HTMLElement;

async function run(): Promise<void> {
  const settings = await loadSettings();
  setUiLanguage(settings.helpLanguage);
  document.documentElement.lang = settings.helpLanguage;
  note.textContent = uiText().chatgpt.finishing;

  const { error, panelTabId } = await completeSignIn(query);
  const own = await browser.tabs.getCurrent();
  const back = panelTabId === null ? null : await browser.tabs.update(panelTabId, { active: true }).catch(() => null);
  if (back && own?.id !== undefined) {
    await browser.windows.update(back.windowId, { focused: true }).catch(() => {});
    await browser.tabs.remove(own.id);
    return;
  }
  // That tab is gone: say it here.
  note.textContent = error ? uiText().chatgpt.failed[error] : uiText().chatgpt.finished;
}

void run();
