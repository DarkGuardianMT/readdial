import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { ACTION_CLICKED, type ActionClickedMessage } from '@/lib/extract/messages';
import {
  hostPageCards,
  onCloudSitesChanged,
  readArticle,
  stopWorkingAhead,
  warmOllama,
  onTabLoaded,
  onTabRemoved,
  watchForPageCards,
} from '@/lib/page-cards/background-cards';
import { closeOffscreen, ensureOffscreen, warmLocalModel } from '@/lib/local/offscreen-client';
import { emptyOllama, stopBuiltInModel, unloadUsedOllamaModels } from '@/lib/local/one-model';
import { MAKE_ROOM, OFFSCREEN_IDLE, OFFSCREEN_OPEN, PANEL_USES_MODEL } from '@/lib/local/offscreen-protocol';
import { LOCAL_READ, LOCAL_WARM, isLocalReadMessage } from '@/lib/page-cards/protocol';
import { onlyTabPanels, openTabPanel } from '@/lib/panel-tab';
import { onSignInTabLoaded, onSignInTabRemoved } from '@/lib/providers/chatgpt-connect';
import { CLOUDS_WITH_SITES, watchCloudSites } from '@/lib/settings/cloud-sites';
import { loadCredential, watchCredentials } from '@/lib/settings/credential';
import { pruneSiteLanguages } from '@/lib/settings/site-languages';
import { isSetupComplete, toolbarOpensWindow, usesBuiltInModel } from '@/lib/settings/schema';
import {
  loadLocalModels,
  loadSettings,
  watchLocalModels,
  watchSettings,
} from '@/lib/settings/storage';

/** The small window the toolbar button opens (src/entrypoints/launcher). */
const LAUNCHER = 'launcher.html';

/** The tab a new install opens (src/entrypoints/welcome). */
const WELCOME = '/welcome.html';

/**
 * Once a model is set up, the toolbar button opens the small window; otherwise
 * (setup not done, or the reader chose so) the side panel.
 * Chrome does not keep this when it restarts, so it is set again every time
 * this script starts.
 */
async function applyToolbar(): Promise<void> {
  const [settings, localModels] = await Promise.all([loadSettings(), loadLocalModels()]);
  const small = toolbarOpensWindow(settings, isSetupComplete(settings, await loadCredential(settings), localModels));
  await browser.action.setPopup({ popup: small ? LAUNCHER : '' });
}

export default defineBackground(() => {
  // We open the side panel ourselves instead of letting Chrome do it
  // (openPanelOnActionClick): only a real action click grants activeTab,
  // the temporary permission to read the tab the user is looking at.
  browser.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch((error: unknown) => console.error('Could not set side panel behavior', error));

  // Each tab has its own panel (src/lib/panel-tab.ts).
  onlyTabPanels().catch((error: unknown) => console.error('Could not turn off the window-wide side panel', error));

  // A new install opens the welcome tab once (src/entrypoints/welcome): Chrome
  // opens the side panel only after a click, and the toolbar button may be
  // hidden behind the puzzle piece until it is pinned. Updates open nothing.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== 'install') return;
    browser.tabs
      .create({ url: browser.runtime.getURL(WELCOME) })
      .catch((error: unknown) => console.error('Could not open the welcome tab', error));
  });

  const toolbar = () => void applyToolbar().catch((error: unknown) => console.error('Could not set the toolbar button', error));
  toolbar();
  watchSettings(toolbar);
  watchCredentials(toolbar);
  // Ollama's model and the one in Chrome do not fit on the graphics card together:
  // the one no longer chosen leaves at once, not when the other is first asked.
  watchSettings((settings) => void (settings.provider === 'ollama' ? stopBuiltInModel() : unloadUsedOllamaModels()));
  watchLocalModels(toolbar);

  // Only when the toolbar button has no small window.
  browser.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;
    // Must run straight away, while Chrome still counts it as the user's click.
    openTabPanel(tab.id).catch((error: unknown) => console.error('Could not open the side panel', error));

    // If the panel is already open, tell it that this tab can be read now.
    const message: ActionClickedMessage = { type: ACTION_CLICKED, tabId: tab.id };
    browser.runtime.sendMessage(message).catch(() => {
      // No panel listening yet: it was just opened and reads the tab itself.
    });
  });

  // Help on the page without the side panel (src/lib/page-cards/background-cards.ts).
  watchForPageCards();
  for (const provider of CLOUDS_WITH_SITES) {
    watchCloudSites(provider, (sites) => {
      void onCloudSitesChanged(provider, sites);
      // A forgotten site's language goes with it (src/lib/settings/site-languages.ts).
      void pruneSiteLanguages();
    });
  }
  browser.permissions.onRemoved.addListener(() => void pruneSiteLanguages());
  browser.runtime.onConnect.addListener((port) => hostPageCards(port));
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status !== 'complete') return;
    void onTabLoaded(tabId, tab);
    // Chrome blocked the way back from the ChatGPT sign-in (src/lib/providers/chatgpt-connect.ts).
    void onSignInTabLoaded(tabId, tab.url);
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    void onTabRemoved(tabId);
    // The ChatGPT sign-in tab was closed (src/lib/providers/chatgpt-connect.ts).
    void onSignInTabRemoved(tabId);
  });

  // The local model in the hidden page (src/lib/local/offscreen-client.ts).
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse: (answer: boolean) => void) => {
    const type = (message as { type?: unknown } | null)?.type;
    if (type === LOCAL_WARM) {
      // The small window opened: start loading the model while the reader looks at it.
      void loadSettings().then((settings) => {
        if (usesBuiltInModel(settings)) return warmLocalModel(settings.localModel, settings.helpLanguage).catch(() => {});
        if (settings.provider === 'ollama') return warmOllama(settings);
        return undefined;
      });
    } else if (type === OFFSCREEN_OPEN) {
      // A side panel wants the model, which lives in the hidden page.
      ensureOffscreen().then(
        () => sendResponse(true),
        () => sendResponse(false),
      );
      return true; // The answer comes later.
    } else if (type === MAKE_ROOM) {
      // The hidden page holds the graphics card now, so no request to Ollama can start.
      emptyOllama().then(
        () => sendResponse(true),
        () => sendResponse(false),
      );
      return true; // The answer comes later.
    } else if (type === PANEL_USES_MODEL) {
      // The panel's paragraphs go first: the small window's work ahead stops (a click on the page still works).
      stopWorkingAhead();
    } else if (type === OFFSCREEN_IDLE) {
      // Unused for 10 minutes with no side panel in front, so no work ahead either.
      void closeOffscreen();
    } else if (isLocalReadMessage(message)) {
      // "Simplify this page": the whole article. Answered at once: the small window closes.
      sendResponse(true);
      void readArticle(message.tabId, 'all');
    }
    return undefined;
  });
});
