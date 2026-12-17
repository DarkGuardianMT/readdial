// Help on the page without the side panel. "Read on this page" in the small
// window turns it on for one tab; then the background script does what the
// side panel does otherwise, for the texts the reader clicks: it simplifies
// them with the cloud model, under the same rules (the site's cloud consent,
// read again right before each request; the monthly budget; Forget).
// Only the cloud model: a local model needs a page that stays open.
//
// Which tabs have it on, and the answers, are kept in storage.session: in
// memory, never written to disk, gone when Chrome closes. The background
// script keeps nothing itself, because Chrome ends it after 30 idle seconds.

import { browser, type Browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { normalizeWhitespace } from '../extract/paragraphs';
import { createGuardedProvider } from '../providers/guarded-provider';
import { atomically } from '../settings/atomic';
import { cloudSource, loadCloudSites } from '../settings/cloud-sites';
import { activeModelKey, type Settings } from '../settings/schema';
import { loadApiKey, loadSettings, watchApiKey, watchSettings } from '../settings/storage';
import { promptVersionFor } from '../simplify/prompts';
import { describeSimplifyError } from '../simplify/queue';
import { simplifyParagraph } from '../simplify/simplify';
import { pickIndex, pickRefusal } from './picks';
import {
  PAGE_CARDS_BACKGROUND_PORT,
  isPageToPanel,
  type BackgroundCardsCommand,
  type CardContent,
  type PanelToPage,
} from './protocol';

/** One tab with the help on. */
export interface TabCards {
  /** The page it was turned on for. Other pages of the same site keep it on. */
  url: string;
  /** The site, as the cloud consent names it ("https://www.nos.nl"). */
  site: string;
  /** Texts the reader clicked on this page; a text's place in the list is its index. */
  picks: string[];
}

type CardsByTab = Record<string, TabCards>;

const tabsItem = storage.defineItem<CardsByTab>('session:pageCards', { fallback: {} });
/** Simplified texts, oldest first: [key, text]. */
const answersItem = storage.defineItem<[string, string][]>('session:pageCardAnswers', { fallback: [] });

/** How many simplified texts are kept, for all tabs together. */
export const MAX_ANSWERS = 200;

// --- Pure parts, unit-tested ------------------------------------------------

/** The site of a page, or null when it has none the cloud consent can name. */
export function siteOf(url: string | undefined): string | null {
  if (!url) return null;
  const source = cloudSource({ source: 'page', url });
  return source.kind === 'site' ? source.site : null;
}

/** Answers depend on the level, the model and the prompt; the site is kept so Forget can drop them. */
export function answerKey(settings: Settings, site: string, text: string): string {
  const run = `${settings.level}|${activeModelKey(settings)}|${promptVersionFor(settings.provider)}`;
  return `${run}\n${site}\n${normalizeWhitespace(text)}`;
}

/** Adds an answer as the newest one, keeping at most `max`. */
export function rememberAnswer(answers: [string, string][], key: string, text: string, max = MAX_ANSWERS): [string, string][] {
  const next = answers.filter(([known]) => known !== key);
  next.push([key, text]);
  return next.slice(Math.max(0, next.length - max));
}

/** Only the answers from sites that are still allowed. */
export function answersOfSites(answers: [string, string][], sites: readonly string[]): [string, string][] {
  return answers.filter(([key]) => sites.includes(key.split('\n')[1] ?? ''));
}

/** What to do when a tab with the help on finished loading a page. */
export function afterNavigation(state: TabCards | undefined, url: string | undefined): 'restart' | 'stop' | 'nothing' {
  if (!state) return 'nothing';
  // No address: Chrome no longer lets ReadDial see this tab.
  return siteOf(url) === state.site ? 'restart' : 'stop';
}

// --- Turning it on and off --------------------------------------------------

function changeTabs(change: (tabs: CardsByTab) => CardsByTab): Promise<void> {
  return atomically('pageCards', async () => tabsItem.setValue(change(await tabsItem.getValue())));
}

/** The tab's state, if the help is on there for the site of `url`. */
export async function pageCardsOn(tabId: number, url: string | undefined): Promise<TabCards | null> {
  const state = (await tabsItem.getValue())[tabId];
  return state && siteOf(url) === state.site ? state : null;
}

/**
 * Turns the help on in a tab. Needs access to the tab: right after a click on
 * the toolbar button (activeTab), and afterwards on the same site.
 */
export async function startPageCards(tabId: number, url: string): Promise<void> {
  const site = siteOf(url);
  if (!site) throw new Error('ReadDial cannot tell which website this page belongs to.');
  await browser.scripting.executeScript({ target: { tabId }, files: ['/page-cards.js'] });
  await changeTabs((tabs) => ({ ...tabs, [tabId]: { url, site, picks: [] } }));
  // In the page script's own world, where it left its handle (src/entrypoints/page-cards.ts).
  const [result] = await browser.scripting.executeScript({
    target: { tabId },
    func: (pageUrl: string) => window.__readdialPageCards?.startBackground(pageUrl) ?? false,
    args: [url],
  });
  if (result?.result !== true) {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
    throw new Error('The tab shows another page now. Click the ReadDial button again.');
  }
}

/** Turns the help off in a tab; the page goes back to normal. */
export async function stopPageCards(tabId: number): Promise<void> {
  await changeTabs(({ [tabId]: _removed, ...others }) => others);
  const command: BackgroundCardsCommand = { type: 'readdial/cards-stop' };
  await browser.tabs.sendMessage(tabId, command).catch(() => {
    // The tab is gone or shows another page: nothing to clean up there.
  });
}

/** Turns the help off in every tab for which `which` says so. */
export async function stopPageCardsWhere(which: (state: TabCards) => boolean): Promise<void> {
  const tabs = await tabsItem.getValue();
  await Promise.all(
    Object.entries(tabs)
      .filter(([, state]) => which(state))
      .map(([tabId]) => stopPageCards(Number(tabId))),
  );
}

async function sidePanelOpen(windowId: number): Promise<boolean> {
  const contexts = await browser.runtime.getContexts({ contextTypes: ['SIDE_PANEL'], windowIds: [windowId] });
  return contexts.length > 0;
}

/**
 * A tab finished loading a page. With the help on, it comes back on the next
 * page of the same site; on another site, or with the side panel open in that
 * window (the panel then shows its own help), it goes off.
 */
export async function onTabLoaded(tabId: number, tab: Browser.tabs.Tab): Promise<void> {
  const state = (await tabsItem.getValue())[tabId];
  const next = afterNavigation(state, tab.url);
  if (next === 'nothing') return;
  if (next === 'stop' || !tab.url || (await sidePanelOpen(tab.windowId))) {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
    return;
  }
  try {
    await startPageCards(tabId, tab.url);
  } catch {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
  }
}

export function onTabRemoved(tabId: number): Promise<void> {
  return changeTabs(({ [tabId]: _removed, ...others }) => others);
}

/** After a Forget: the help goes off on that site, and what was simplified there is dropped. */
export async function onCloudSitesChanged(sites: string[]): Promise<void> {
  await stopPageCardsWhere((state) => !sites.includes(state.site));
  await atomically('pageCardAnswers', async () => answersItem.setValue(answersOfSites(await answersItem.getValue(), sites)));
}

/** Another provider: the help without the panel works with the cloud model only. */
export async function onSettingsChanged(settings: Settings): Promise<void> {
  if (settings.provider !== 'openrouter') await stopPageCardsWhere(() => true);
}

// --- Answering the page -----------------------------------------------------

/**
 * Goes up with every change of the settings or the key. A request leaves only
 * if nothing changed since it started (as in the side panel): an old key or
 * level is not used for it.
 */
let settingsVersion = 0;

/** Call once when the background script starts. */
export function watchForPageCards(): void {
  watchSettings((settings) => {
    settingsVersion++;
    void onSettingsChanged(settings);
  });
  watchApiKey(() => settingsVersion++);
}

/** Requests on their way. Chrome ends a background script that looks idle for 30 s, also in the middle of one. */
let busy = 0;
let keepAlive: ReturnType<typeof setInterval> | undefined;

function whileBusy<T>(work: Promise<T>): Promise<T> {
  busy++;
  // Any extension call counts as activity (Chrome's own advice for long work).
  if (busy === 1) keepAlive = setInterval(() => void browser.runtime.getPlatformInfo(), 20_000);
  return work.finally(() => {
    busy--;
    if (busy === 0) clearInterval(keepAlive);
  });
}

export interface HostOptions {
  /** Injected in tests. */
  simplify?: typeof simplifyParagraph;
  createProvider?: typeof createGuardedProvider;
}

const CLOUD_ONLY =
  'Without its side panel, ReadDial works with the cloud model only. Click the ReadDial button in the toolbar to read this page in the side panel.';

/** Answers one page that has the help on: the page opened this connection. */
export function hostPageCards(port: Browser.runtime.Port, options: HostOptions = {}): void {
  if (port.name !== PAGE_CARDS_BACKGROUND_PORT) return;
  const tabId = port.sender?.tab?.id;
  // Chrome tells where the page is; the page itself cannot claim another site.
  const url = port.sender?.url;
  if (tabId === undefined || !url || port.sender?.frameId !== 0) {
    port.disconnect();
    return;
  }
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  const post = (message: PanelToPage) => {
    try {
      port.postMessage(message);
    } catch {
      // The page went away.
    }
  };

  port.onMessage.addListener((message: unknown) => {
    if (!isPageToPanel(message)) return;
    if (message.type === 'pick') void whileBusy(pick(message.text));
    else if (message.type === 'retry') void whileBusy(simplify(message.index));
  });

  async function pick(text: string): Promise<void> {
    const index = await atomically('pageCards', async () => {
      const tabs = await tabsItem.getValue();
      const state = tabs[tabId as number];
      if (!state || siteOf(url) !== state.site) return -1;
      const picks = [...state.picks];
      const found = pickIndex([], [], picks, text);
      await tabsItem.setValue({ ...tabs, [tabId as number]: { ...state, picks } });
      return found;
    });
    if (index < 0) {
      post({ type: 'off' });
      return;
    }
    // First the index, so the page knows that the card after it is for this text.
    post({ type: 'picked', text, index });
    await simplify(index);
  }

  async function simplify(index: number): Promise<void> {
    const version = settingsVersion;
    const state = await pageCardsOn(tabId as number, url);
    if (!state) {
      post({ type: 'off' });
      return;
    }
    const text = state.picks[index];
    if (text === undefined) return;
    const [settings, apiKey, sites] = await Promise.all([loadSettings(), loadApiKey(), loadCloudSites()]);
    const card = (content: CardContent) =>
      post({ type: 'card', index, label: `ReadDial · ${settings.level} · cloud`, content });

    if (settings.provider !== 'openrouter' || apiKey === '' || settings.model === '') {
      card({ kind: 'not-simplified', reason: CLOUD_ONLY });
      return;
    }
    if (!sites.includes(state.site)) {
      card({
        kind: 'not-simplified',
        reason: 'This site is not allowed to send text to the cloud. Click the ReadDial button in the toolbar to allow it.',
      });
      return;
    }
    const refusal = pickRefusal(text, index, {
      targetLanguage: settings.targetLanguage,
      maxPerPage: settings.limits.maxParagraphsPerPage,
      anyLanguage: false,
    });
    if (refusal) {
      card({ kind: 'not-simplified', reason: refusal });
      return;
    }

    const key = answerKey(settings, state.site, text);
    const known = (await answersItem.getValue()).find(([entry]) => entry === key);
    if (known) {
      card({ kind: 'done', text: known[1], lang: settings.targetLanguage, help: null });
      return;
    }

    card({ kind: 'waiting' });
    const provider = (options.createProvider ?? createGuardedProvider)(settings, apiKey, {
      site: state.site,
      mayStillSend: () => !controller.signal.aborted && settingsVersion === version,
    });
    try {
      const result = await (options.simplify ?? simplifyParagraph)(provider, text, {
        level: settings.level,
        language: settings.targetLanguage,
        promptVersion: promptVersionFor(settings.provider),
        signal: controller.signal,
        priority: 'user',
      });
      await atomically('pageCardAnswers', async () =>
        answersItem.setValue(rememberAnswer(await answersItem.getValue(), key, result.text)),
      );
      card({ kind: 'done', text: result.text, lang: settings.targetLanguage, help: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      const described = describeSimplifyError(error);
      card({
        kind: 'error',
        message: described?.message ?? 'The settings changed while this text was on its way. Click Retry.',
      });
    }
  }
}
