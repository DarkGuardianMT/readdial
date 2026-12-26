// The side panel belongs to the tab it was opened in: Chrome hides it in
// other tabs and shows it again, as it was, when the reader comes back (tried
// in Chrome 159: the hidden panel's page goes on, with its article and
// scroll position). The panel's address names its tab (?tab=12).
//
// A hidden panel must not keep the graphics card busy: the reader may read in
// another tab, with a panel of its own. panelInFront says when to hold back.

import { browser } from 'wxt/browser';

const PANEL_PAGE = 'sidepanel.html';

export function panelPath(tabId: number): string {
  return `${PANEL_PAGE}?tab=${tabId}`;
}

/** The tab named in a panel's address; undefined for a panel opened without one. */
export function tabOfPanel(address: string): number | undefined {
  const value = /[?&]tab=(\d+)/.exec(address)?.[1];
  return value === undefined ? undefined : Number(value);
}

/** The tab this side panel belongs to. */
export const panelTabId = typeof location === 'undefined' ? undefined : tabOfPanel(location.search);

/**
 * Turns off the panel for the whole window, which the manifest turns on:
 * otherwise Chrome shows a second, empty panel in every tab the reader goes to
 * while a tab's own panel is open. Chrome forgets this when it restarts.
 */
export function onlyTabPanels(): Promise<void> {
  return browser.sidePanel.setOptions({ enabled: false });
}

/**
 * Opens the tab's side panel; one that is open already stays as it is. Must
 * run straight from the reader's click, so nothing is awaited before `open`.
 */
export function openTabPanel(tabId: number): Promise<void> {
  const enabling = browser.sidePanel.setOptions({ tabId, path: panelPath(tabId), enabled: true });
  const opening = browser.sidePanel.open({ tabId });
  return Promise.all([enabling, opening]).then(() => undefined);
}

/** Whether the tab has a side panel, also one that is hidden now. */
export async function tabPanelOpen(tabId: number): Promise<boolean> {
  // Not by window: Chrome gives -1 as the window of a side panel.
  const panels = await browser.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] });
  return panels.some((panel) => tabOfPanel(panel.documentUrl ?? '') === tabId);
}

/**
 * Whether this panel's tab is the one shown in its window. A window that is
 * minimised or behind another one still counts: an article goes on being
 * simplified while the reader does something else for a moment.
 */
export class PanelInFront {
  private front = true;
  private readonly listeners = new Set<() => void>();
  private checks = 0;

  constructor(private readonly tabId: number | undefined) {
    if (tabId === undefined || typeof document === 'undefined') return;
    const check = () => void this.check();
    document.addEventListener('visibilitychange', check);
    browser.tabs.onActivated.addListener(check);
  }

  get = (): boolean => this.front;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private async check(): Promise<void> {
    const mine = ++this.checks;
    const front =
      document.visibilityState === 'visible' ||
      (await browser.tabs.get(this.tabId as number).then(
        (tab) => tab.active,
        () => false, // The tab is gone; the panel goes with it.
      ));
    // Only the newest check counts: an older one may answer late.
    if (mine !== this.checks || front === this.front) return;
    this.front = front;
    for (const listener of this.listeners) listener();
  }
}

export const panelInFront = new PanelInFront(panelTabId);
