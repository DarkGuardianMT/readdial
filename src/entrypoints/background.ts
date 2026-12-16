import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { ACTION_CLICKED, type ActionClickedMessage } from '@/lib/extract/messages';

export default defineBackground(() => {
  // We open the side panel ourselves instead of letting Chrome do it
  // (openPanelOnActionClick): only a real action click grants activeTab,
  // the temporary permission to read the tab the user is looking at.
  browser.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch((error: unknown) => console.error('Could not set side panel behavior', error));

  browser.action.onClicked.addListener((tab) => {
    // Must run straight away, while Chrome still counts it as the user's click.
    browser.sidePanel
      .open({ windowId: tab.windowId })
      .catch((error: unknown) => console.error('Could not open the side panel', error));

    // If the panel is already open, tell it that this tab can be read now.
    if (tab.id !== undefined) {
      const message: ActionClickedMessage = { type: ACTION_CLICKED, tabId: tab.id };
      browser.runtime.sendMessage(message).catch(() => {
        // No panel listening yet: it was just opened and reads the tab itself.
      });
    }
  });
});
