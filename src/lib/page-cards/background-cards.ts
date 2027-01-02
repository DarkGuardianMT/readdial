// Help on the page without the side panel. "Simplify this page" in the small
// window turns it on for one tab; then the background script does what the
// side panel does otherwise, for the texts the reader clicks: it simplifies
// them, and with the cloud model explains a word clicked in the card, under
// the same rules (the site's cloud consent, read again right before each
// request; the monthly budget; Forget). It also takes over when the side panel
// closes while its help is on in a tab (keepAfterPanel, 19 Dec 2026), so the
// paragraphs the panel simplified stay on the page a click away.
//
// With the cloud model only clicked texts are simplified. The local model runs
// in a hidden page (src/lib/local/offscreen-client.ts) and costs nothing, so
// it also works through the article ahead of the reader, one paragraph at a
// time: "Simplify this page" starts the article, and the work stays
// LOCAL_AHEAD_PARAGRAPHS ahead of the furthest paragraph the page says the
// reader reached (19 Dec 2026); the next article of the same site, where the
// help comes back by itself, gets its first AUTO_FIRST_PARAGRAPHS, and the
// rest the same way once the reader clicks a paragraph there (the reader's
// choice, 18 Dec 2026). A clicked paragraph goes first.
//
// Which tabs have it on, the answers and the explained phrases, are kept in storage.session: in
// memory, never written to disk, gone when Chrome closes. The background
// script keeps nothing itself, because Chrome ends it after 30 idle seconds.

import { browser, type Browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { choosePageLanguage, pickedTextLanguage } from '../extract/page-language';
import { isSimplifiable, normalizeWhitespace, type Block } from '../extract/paragraphs';
import type { PageExtractResult } from '../extract/types';
import { articleBlocks, createOffscreenProvider, translateText } from '../local/offscreen-client';
import { MAX_ANSWERS, answerKey, answersItem, keepAnswer, rememberAnswer } from './kept-answers';
import { analyzePhrases, type LocatedPhrase } from '../phrases/analyze';
import { explainClicked, type ClickedOptions, type TranslateText } from '../phrases/clicked';
import { mergePhrases, sentenceSpanAt, wordAt } from '../phrases/locate';
import { clickedRequestFor, phrasePromptVersionFor } from '../phrases/prompts';
import { createGuardedProvider, type GuardedProviderOptions } from '../providers/guarded-provider';
import { tabPanelOpen } from '../panel-tab';
import { atomically } from '../settings/atomic';
import { cloudSource, loadCloudSites } from '../settings/cloud-sites';
import { loadCredential, watchCredentials } from '../settings/credential';
import {
  activeModelKey,
  cloudModelName,
  hasModelOnDevice,
  readingSettings,
  PROVIDERS,
  isCloud,
  runsOnDevice,
  usesBuiltInModel,
  type PageLanguage,
  type ProviderId,
  type ReadingSettings,
  type Settings,
  type TargetLanguage,
} from '../settings/schema';
import { loadLocalModels, loadSettings, watchSettings } from '../settings/storage';
import type { ChatPriority, ChatProvider } from '../providers/types';
import { setUiLanguage, uiText } from '../i18n';
import { promptVersionFor } from '../simplify/prompts';
import { LOCAL_AHEAD_PARAGRAPHS, describeSimplifyError } from '../simplify/queue';
import { simplifyParagraph } from '../simplify/simplify';
import { saveLookup } from '../notebook/store';
import { cardHelp, originalWordHelp, phraseIndexAt, type CardPhrases } from './help';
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
  /**
   * The article's paragraphs the local model simplifies ahead of the reader;
   * a paragraph's place in the list is its index. Empty with the cloud model.
   */
  blocks?: string[];
  /** Texts the reader clicked on this page; their indices follow the blocks'. */
  picks: string[];
  /** The model it was turned on with: another one turns it off. Missing: the cloud (before 18 Dec 2026). */
  provider?: ProviderId;
  /**
   * How far the local model works ahead: a few paragraphs ahead of the reader
   * (LOCAL_AHEAD_PARAGRAPHS), or only the first paragraphs until the reader clicks one.
   */
  auto?: 'all' | 'first';
  /** The furthest of `blocks` the reader had on screen; missing: none yet. */
  reached?: number;
  /**
   * The page's language, when known: told by the small window, or found when
   * the local model read the article. Missing: the reader's first language.
   */
  language?: PageLanguage;
  /**
   * This turning on, on this very page: a new one for every page of the site.
   * An article read for the page before must not end up on the next one.
   */
  visit?: string;
}

/** Paragraphs simplified ahead on the next article of a site, before the reader clicks one. */
export const AUTO_FIRST_PARAGRAPHS = 3;

type CardsByTab = Record<string, TabCards>;

const tabsItem = storage.defineItem<CardsByTab>('session:pageCards', { fallback: {} });

/** Phrases explained in simplified texts and in original paragraphs, oldest first: [key, phrases]. */
const phrasesItem = storage.defineItem<[string, LocatedPhrase[]][]>('session:pageCardPhrases', { fallback: [] });

export { MAX_ANSWERS, answerKey, rememberAnswer };

// --- Pure parts, unit-tested ------------------------------------------------

/** The site of a page, or null when it has none the cloud consent can name. */
export function siteOf(url: string | undefined): string | null {
  if (!url) return null;
  const source = cloudSource({ source: 'page', url });
  return source.kind === 'site' ? source.site : null;
}

/** The provider the help was turned on with. */
export function providerOf(state: Pick<TabCards, 'provider'>): ProviderId {
  return state.provider ?? 'openrouter';
}

/**
 * Whether a kept answer or phrase list (answerKey, phrasesKey) came from this
 * cloud provider. Its first line names the provider and model; the page's own
 * words come after it. Anything whose provider is not known counts too, so a
 * Forget drops it.
 */
export function isKeyOf(provider: ProviderId, key: string): boolean {
  const run = key.split('\n')[0] ?? '';
  const from = PROVIDERS.find(({ id }) => run.includes(`|${id}:`))?.id;
  return from === undefined || from === provider;
}

/** Phrases depend on the help language, the page language, the level, the model and the prompt, and on the simplified text. */
export function phrasesKey(settings: ReadingSettings, site: string, text: string): string {
  const run = `${settings.helpLanguage}|${settings.language}|${settings.level}|${activeModelKey(settings)}|${phrasePromptVersionFor(settings.provider)}`;
  return `${run}\n${site}\n${text}`;
}

/** Only the answers from sites that are still allowed. */
export function answersOfSites<T>(answers: [string, T][], sites: readonly string[]): [string, T][] {
  return answers.filter(([key]) => sites.includes(key.split('\n')[1] ?? ''));
}

/** The text at `index`: an article paragraph, or after them a text the reader picked. */
export function textAt(state: TabCards, index: number): string | undefined {
  const blocks = state.blocks ?? [];
  return index < blocks.length ? blocks[index] : state.picks[index - blocks.length];
}

/**
 * The article's paragraphs to simplify ahead: none on a list page or in a
 * language the reader does not read. All of them: the local model has no
 * limit per page, it follows the reader (see nextAhead).
 */
export function aheadParagraphs(
  blocks: Block[],
  list: boolean,
  settings: Pick<Settings, 'readingLanguages'>,
  /** The page's own language label. */
  label = '',
): string[] {
  if (list) return [];
  const texts = blocks.filter(isSimplifiable).map((block) => block.text);
  if (texts.length === 0 || choosePageLanguage(texts.join(' '), label, settings.readingLanguages).other) return [];
  return texts;
}

/**
 * The language the text at `index` is simplified in: the page's for the
 * article's paragraphs; a picked text's own when its words tell, else the page's.
 */
export function textLanguage(
  state: Pick<TabCards, 'blocks' | 'language'>,
  index: number,
  text: string,
  reading: readonly TargetLanguage[],
): PageLanguage {
  const page = state.language ?? reading[0] ?? 'nl';
  return index < (state.blocks?.length ?? 0) ? page : pickedTextLanguage(text, page, reading).language;
}

/** The next paragraph to simplify ahead, or -1: not done, not on its way, not failed. */
export function nextAhead(
  state: TabCards,
  done: (text: string) => boolean,
  failed: ReadonlySet<number>,
): number {
  const blocks = state.blocks ?? [];
  if (!state.auto) return -1;
  const limit = Math.min(
    blocks.length,
    state.auto === 'all' ? (state.reached ?? -1) + 1 + LOCAL_AHEAD_PARAGRAPHS : AUTO_FIRST_PARAGRAPHS,
  );
  for (let index = 0; index < limit; index++) {
    if (!failed.has(index) && !done(blocks[index] as string)) return index;
  }
  return -1;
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
export async function startPageCards(tabId: number, url: string, language?: PageLanguage): Promise<void> {
  const site = siteOf(url);
  if (!site) throw new Error(uiText().card.unknownSite);
  const { provider } = await loadSettings();
  stopAheadIn(tabId);
  const visit = crypto.randomUUID();
  await browser.scripting.executeScript({ target: { tabId }, files: ['/page-cards.js'] });
  await changeTabs((tabs) => ({ ...tabs, [tabId]: { url, site, picks: [], provider, visit, ...(language ? { language } : {}) } }));
  // In the page script's own world, where it left its handle (src/entrypoints/page-cards.ts).
  const [result] = await browser.scripting.executeScript({
    target: { tabId },
    func: (pageUrl: string) => window.__readdialPageCards?.startBackground(pageUrl) ?? false,
    args: [url],
  });
  if (result?.result !== true) {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
    throw new Error(uiText().card.tabMoved);
  }
}

/** Turns the help off in a tab; the page goes back to normal. */
export async function stopPageCards(tabId: number): Promise<void> {
  stopAheadIn(tabId);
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

/**
 * A tab finished loading a page. With the help on, it comes back on the next
 * page of the same site; on another site, or with a side panel open in that
 * tab (the panel then shows its own help), it goes off.
 */
export async function onTabLoaded(tabId: number, tab: Browser.tabs.Tab): Promise<void> {
  const state = (await tabsItem.getValue())[tabId];
  const next = afterNavigation(state, tab.url);
  if (next === 'nothing') return;
  if (next === 'stop' || !tab.url || (await tabPanelOpen(tabId))) {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
    return;
  }
  try {
    // The next page of the same site: most likely in the same language. The local model reads it again.
    await startPageCards(tabId, tab.url, state?.language);
  } catch {
    await changeTabs(({ [tabId]: _removed, ...others }) => others);
    return;
  }
  // Came back by itself: the local model does the first paragraphs only, until the reader starts.
  if (state && !isCloud(providerOf(state))) await readArticle(tabId, 'first');
}

/**
 * The side panel closed while its help was on in this tab (the page says so,
 * see keepWithoutPanel in src/entrypoints/page-cards.ts): the small window's
 * help takes over, so what the panel simplified (kept in storage.session)
 * stays a click away. Only with the help on the page turned on, on a page with
 * a site, and for the cloud on a site the reader allowed. The local model
 * starts no new work by itself: it only marks the article (the first
 * paragraphs, which the panel most likely did), and goes ahead of the reader
 * once the reader clicks a paragraph. Returns whether the help is on.
 */
export async function keepAfterPanel(
  tabId: number,
  url: string,
  language: PageLanguage | undefined,
  options: HostOptions = {},
): Promise<boolean> {
  const site = siteOf(url);
  if (!site) return false;
  const settings = await loadSettings();
  if (!settings.pageHelp) return false;
  if (!runsOnDevice(settings) && !(await loadCloudSites(settings.provider)).includes(site)) return false;
  try {
    await startPageCards(tabId, url, language);
  } catch {
    return false; // ReadDial may not reach this tab any more, or it shows another page now.
  }
  if (runsOnDevice(settings)) await readArticle(tabId, 'first', options);
  return true;
}

export function onTabRemoved(tabId: number): Promise<void> {
  stopAheadIn(tabId);
  return changeTabs(({ [tabId]: _removed, ...others }) => others);
}

/**
 * After a Forget: this cloud's help goes off on that site, and what it
 * simplified there is dropped. The local model's work never left the computer,
 * and another cloud has a yes of its own.
 */
export async function onCloudSitesChanged(provider: ProviderId, sites: string[]): Promise<void> {
  const keep = <T>(answers: [string, T][]) => {
    const allowed = answersOfSites(answers, sites);
    return answers.filter((entry) => !isKeyOf(provider, entry[0]) || allowed.includes(entry));
  };
  await stopPageCardsWhere((state) => providerOf(state) === provider && !sites.includes(state.site));
  await atomically('pageCardAnswers', async () => {
    await answersItem.setValue(keep(await answersItem.getValue()));
    await phrasesItem.setValue(keep(await phrasesItem.getValue()));
  });
}

/** Another model: the help goes off where it was turned on with the other one. */
export async function onSettingsChanged(settings: Settings): Promise<void> {
  await stopPageCardsWhere((state) => providerOf(state) !== settings.provider);
}

// --- The local model, ahead of the reader -----------------------------------

/** Tabs where the local model works ahead, to stop it there. */
const ahead = new Map<number, AbortController>();

/** Forgotten at once, so that the tab's next page can start its own work ahead. */
function stopAheadIn(tabId: number): void {
  ahead.get(tabId)?.abort();
  ahead.delete(tabId);
}

/** A side panel uses the model now. Work ahead stops; a click on a paragraph still asks again. */
export function stopWorkingAhead(): void {
  for (const controller of ahead.values()) controller.abort();
  ahead.clear();
}

/**
 * Reads the article in a tab whose help is on, marks its paragraphs on the
 * page and starts simplifying them ahead with the local model. Does nothing
 * with the cloud model, on a list page or in another language.
 */
export async function readArticle(tabId: number, mode: 'all' | 'first', options: HostOptions = {}): Promise<void> {
  const settings = await loadSettings();
  if (!runsOnDevice(settings)) return;
  const visit = (await tabsItem.getValue())[tabId]?.visit;
  let page: PageExtractResult | undefined;
  /** The very page the article is from. */
  let documentId: string | undefined;
  try {
    const [injection] = await browser.scripting.executeScript({ target: { tabId }, files: ['/extract-article.js'] });
    page = injection?.result as PageExtractResult | undefined;
    documentId = injection?.documentId;
  } catch {
    return; // The tab moved on, or ReadDial may not read it any more.
  }
  if (!page?.ok) return;
  const { blocks, list } = await (options.articleBlocks ?? articleBlocks)(page.html);
  const texts = aheadParagraphs(blocks, list, settings, page.lang);
  if (texts.length === 0) return;
  const language = choosePageLanguage(texts.join(' '), page.lang, settings.readingLanguages).language;
  const site = siteOf(page.url);
  const stored = await atomically('pageCards', async () => {
    const tabs = await tabsItem.getValue();
    const state = tabs[tabId];
    // Still the page it was read from, and nothing picked yet (picked indices would move).
    if (!state || state.visit !== visit || state.site !== site || state.picks.length > 0) return false;
    await tabsItem.setValue({ ...tabs, [tabId]: { ...state, blocks: texts, auto: mode, language } });
    return true;
  });
  if (!stored) return;
  await browser.scripting
    .executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: (paragraphs: { index: number; text: string }[]) => window.__readdialPageCards?.markBackground(paragraphs) ?? 0,
      args: [texts.map((text, index) => ({ index, text }))],
    })
    .catch(() => {});
  void whileBusy(runAhead(tabId, options));
}

/** The reader clicked on the page: from now on the whole article is done ahead. */
async function readerStarted(tabId: number, options: HostOptions): Promise<void> {
  const changed = await atomically('pageCards', async () => {
    const tabs = await tabsItem.getValue();
    const state = tabs[tabId];
    if (state?.auto !== 'first') return false;
    await tabsItem.setValue({ ...tabs, [tabId]: { ...state, auto: 'all' } });
    return true;
  });
  if (changed) void whileBusy(runAhead(tabId, options));
}

/** The reader scrolled to the article's paragraph at `index`: the local model goes on up to a few paragraphs after it. */
async function readerReached(tabId: number, url: string, index: number, options: HostOptions): Promise<void> {
  const goOn = await atomically('pageCards', async () => {
    const tabs = await tabsItem.getValue();
    const state = tabs[tabId];
    if (!state || siteOf(url) !== state.site || index <= (state.reached ?? -1)) return false;
    await tabsItem.setValue({ ...tabs, [tabId]: { ...state, reached: index } });
    return state.auto === 'all';
  });
  if (goOn) void whileBusy(runAhead(tabId, options));
}

/** Simplifies the article's paragraphs ahead, one at a time, as a "background" request. */
async function runAhead(tabId: number, options: HostOptions): Promise<void> {
  if (ahead.has(tabId)) return; // Already working: it reads the tab's state again before each paragraph.
  const controller = new AbortController();
  ahead.set(tabId, controller);
  const failed = new Set<number>();
  try {
    for (;;) {
      const [state, stored, answers] = await Promise.all([
        tabsItem.getValue().then((tabs) => tabs[tabId]),
        loadSettings(),
        answersItem.getValue(),
      ]);
      if (controller.signal.aborted || !state || isCloud(providerOf(state)) || !runsOnDevice(stored)) return;
      const settings = readingSettings(stored, state.language ?? stored.readingLanguages[0] ?? 'nl');
      const done = (text: string) => {
        const key = answerKey(settings, state.site, text);
        return answers.some(([entry]) => entry === key) || answering.has(key);
      };
      const index = nextAhead(state, done, failed);
      if (index < 0) return;
      try {
        await answerText(settings, '', state.site, state.blocks?.[index] as string, 'background', controller.signal, options);
      } catch {
        if (controller.signal.aborted) return;
        failed.add(index); // Shown with Retry when the reader opens it.
      }
    }
  } finally {
    if (ahead.get(tabId) === controller) ahead.delete(tabId);
  }
}

/** Simplifications on their way, by answerKey: a click on a paragraph being done ahead waits for it. */
const answering = new Map<string, Promise<string>>();

/** The chosen model, as the background script asks it: the one in Chrome through the hidden page. */
function providerFor(settings: Settings, credential: string, gate: GuardedProviderOptions, options: HostOptions): ChatProvider {
  return usesBuiltInModel(settings)
    ? (options.createLocalProvider ?? createOffscreenProvider)(settings.localModel, settings.helpLanguage)
    : (options.createProvider ?? createGuardedProvider)(settings, credential, gate);
}

/**
 * The simplified text: from the answers kept, from a request already on its
 * way, or from a new one. The caller has checked consent and the model.
 */
async function answerText(
  settings: ReadingSettings,
  credential: string,
  site: string,
  text: string,
  priority: ChatPriority,
  signal: AbortSignal,
  options: HostOptions,
  mayStillSend: () => boolean = () => !signal.aborted,
): Promise<string> {
  const key = answerKey(settings, site, text);
  const known = (await answersItem.getValue()).find(([entry]) => entry === key);
  if (known) return known[1];
  const running = answering.get(key);
  if (running) return running;
  const provider = providerFor(settings, credential, { site, mayStillSend }, options);
  const work = (async () => {
    const result = await (options.simplify ?? simplifyParagraph)(provider, text, {
      level: settings.level,
      language: settings.language,
      promptVersion: promptVersionFor(settings.provider),
      signal,
      priority,
    });
    await keepAnswer(settings, site, text, result.text);
    return result.text;
  })();
  answering.set(key, work);
  void work.then(
    () => answering.delete(key),
    () => answering.delete(key),
  );
  return work;
}

// --- Answering the page -----------------------------------------------------

/**
 * Goes up with every change of the settings, the key or the ChatGPT connection. A request leaves only
 * if nothing changed since it started (as in the side panel): an old key or
 * level is not used for it.
 */
let settingsVersion = 0;

/** Call once when the background script starts. */
export function watchForPageCards(): void {
  // Texts this script sends to the page follow the reader's language.
  void loadSettings().then((settings) => setUiLanguage(settings.helpLanguage));
  watchSettings((settings) => {
    setUiLanguage(settings.helpLanguage);
    settingsVersion++;
    void onSettingsChanged(settings);
  });
  watchCredentials(() => settingsVersion++);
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

/** The small window opened: has Ollama load its model while the reader looks at it. One word is asked, and not used. */
export function warmOllama(settings: Settings): Promise<void> {
  return whileBusy(
    createGuardedProvider(settings, '')
      .chat([{ role: 'user', content: 'Reply with the single word OK.' }], { maxTokens: 1, temperature: 0 })
      // What is wrong, if anything, the small window says itself.
      .then(() => {}, () => {}),
  );
}

export interface HostOptions {
  /** Injected in tests. */
  simplify?: typeof simplifyParagraph;
  analyze?: typeof analyzePhrases;
  createProvider?: typeof createGuardedProvider;
  createLocalProvider?: typeof createOffscreenProvider;
  /** Chrome's Translator in the hidden page. */
  translate?: TranslateText;
  explainLocal?: typeof explainLocalWord;
  articleBlocks?: typeof articleBlocks;
  saveLookup?: typeof saveLookup;
}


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
    else if (message.type === 'open') void whileBusy(open(message.index));
    else if (message.type === 'retry') void whileBusy(simplify(message.index));
    else if (message.type === 'word') void whileBusy(explain(message.index, message.offset, message.original === true));
    else if (message.type === 'reached') void whileBusy(readerReached(tabId, url, message.index, options));
    else if (message.type === 'keep') void whileBusy(keepAfterPanel(tabId, url, message.language, options));
  });

  /** The last word the reader clicked: only its card is shown, an older lookup's is not. */
  let lastClick: { index: number; offset: number; original: boolean } | null = null;
  /** Lookups on their way, by phrasesKey: a second click on the same text waits for the first. */
  const lookups = new Map<string, Promise<unknown>>();

  /** What the page and the settings allow now, for the text at `index`; null when nothing may be sent. */
  async function current(index: number) {
    const state = await pageCardsOn(tabId as number, url);
    if (!state) {
      post({ type: 'off' });
      return null;
    }
    const text = textAt(state, index);
    if (text === undefined) return null;
    const stored = await loadSettings();
    const [credential, sites] = await Promise.all([loadCredential(stored), loadCloudSites(stored.provider)]);
    setUiLanguage(stored.helpLanguage);
    const settings = readingSettings(stored, textLanguage(state, index, text, stored.readingLanguages));
    return { state, text, settings, credential, sites };
  }

  async function pick(text: string): Promise<void> {
    const index = await atomically('pageCards', async () => {
      const tabs = await tabsItem.getValue();
      const state = tabs[tabId as number];
      if (!state || siteOf(url) !== state.site) return -1;
      const picks = [...state.picks];
      const blocks = (state.blocks ?? []).map((block): Block => ({ kind: 'paragraph', text: block }));
      const found = pickIndex(blocks, blocks.map((_block, at) => at), picks, text);
      await tabsItem.setValue({ ...tabs, [tabId as number]: { ...state, picks } });
      return found;
    });
    if (index < 0) {
      post({ type: 'off' });
      return;
    }
    // First the index, so the page knows that the card after it is for this text.
    post({ type: 'picked', text, index });
    void readerStarted(tabId as number, options);
    await simplify(index);
  }

  /** A click on one of the article's paragraphs that the local model works through. */
  async function open(index: number): Promise<void> {
    // The reader got there: the work ahead goes on after it, also without scrolling.
    void readerStarted(tabId as number, options).then(() => readerReached(tabId as number, url as string, index, options));
    await simplify(index);
  }

  async function simplify(index: number): Promise<void> {
    const version = settingsVersion;
    const now = await current(index);
    if (!now) return;
    const { state, text, settings, credential, sites } = now;
    const local = runsOnDevice(settings);
    const t = uiText();
    const card = (content: CardContent) =>
      post({ type: 'card', index, label: t.card.label(settings.level, local ? t.card.onThisComputer : t.card.cloud), content });

    if (providerOf(state) !== settings.provider) {
      post({ type: 'off' });
      return;
    }
    if (local) {
      if (!hasModelOnDevice(settings, await loadLocalModels())) {
        card({ kind: 'not-simplified', reason: t.card.localMissing });
        return;
      }
    } else if (credential === '' || cloudModelName(settings) === '') {
      card({ kind: 'not-simplified', reason: t.card.cloudOnly });
      return;
    } else if (!sites.includes(state.site)) {
      card({ kind: 'not-simplified', reason: t.card.siteNotAllowed });
      return;
    }
    const article = state.blocks?.length ?? 0;
    // The article's paragraphs were checked when it was read; a picked text is checked now.
    const refusal =
      index < article
        ? null
        : pickRefusal(text, index - article, {
            readingLanguages: settings.readingLanguages,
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
      card(await done(settings, state.site, known[1]));
      return;
    }

    card({ kind: 'waiting' });
    try {
      const simplified = await answerText(settings, credential, state.site, text, 'user', controller.signal, options, () =>
        !controller.signal.aborted && settingsVersion === version,
      );
      card(await done(settings, state.site, simplified));
    } catch (error) {
      if (controller.signal.aborted) return;
      const described = describeSimplifyError(error);
      card({
        kind: 'error',
        message: described?.message ?? t.card.settingsChangedText,
        ...(described?.link && { link: described.link }),
      });
    }
  }

  /** A simplified text in the card; every word in it can be clicked for help. */
  async function done(settings: ReadingSettings, site: string, text: string): Promise<CardContent> {
    const phrases = await knownPhrases(phrasesKey(settings, site, text));
    return {
      kind: 'done',
      text,
      lang: settings.language,
      help: cardHelp(text, { status: 'done', phrases }, null, settings.helpLanguage, undefined),
    };
  }

  /**
   * A click on a word in the card. A phrase found before opens at once; else the
   * model is asked, as in the side panel: OpenRouter about the whole text, told
   * which word was clicked, ChatGPT only about that word. The local model explains only the
   * clicked word, in English that Chrome translates, as in the side panel
   * (see explainLocalWord); Chrome also translates the clicked sentence.
   * With `original` the word was clicked in the original paragraph on the
   * page, once its card showed the simplified text: the original is looked up
   * as a text of its own, and the card keeps its simplified text.
   */
  async function explain(index: number, offset: number, original: boolean, waited = false): Promise<void> {
    const version = settingsVersion;
    const now = await current(index);
    if (!now) return;
    const { state, text: source, settings, credential, sites } = now;
    const local = runsOnDevice(settings);
    if (local) {
      if (!hasModelOnDevice(settings, await loadLocalModels())) return;
    } else if (credential === '' || cloudModelName(settings) === '' || !sites.includes(state.site)) return;
    const answer = (await answersItem.getValue()).find(([entry]) => entry === answerKey(settings, state.site, source));
    if (!answer) return;
    /** The simplified text the card shows. */
    const simplified = answer[1];
    /** The text the word was clicked in. */
    const text = original ? source : simplified;
    const word = wordAt(text, offset);
    if (!word) return;
    const click = { index, offset: word.start, original };
    if (!waited) lastClick = click;
    /** The card's own underlines, when the word was clicked in the original. */
    const cardPhrases = original ? await knownPhrases(phrasesKey(settings, state.site, simplified)) : [];
    const translate = options.translate ?? translateText;
    /** The clicked sentence in the help language, once Chrome translated it (local model only). */
    let sentence: string | undefined;
    let shown: { phrases: CardPhrases; asked: boolean } | null = null;
    /** The clicked phrase went in the word notebook already. */
    let saved = false;
    const show = (phrases: CardPhrases, asked: boolean) => {
      shown = { phrases, asked };
      if (lastClick?.index !== click.index || lastClick.offset !== click.offset || lastClick.original !== original) return;
      const clicked = cardHelp(
        text,
        phrases,
        { offset: word.start, word: word.word, asked },
        settings.helpLanguage,
        sentence === undefined ? undefined : { status: 'done', text: sentence },
      );
      const help = original
        ? originalWordHelp(
            cardHelp(simplified, { status: 'done', phrases: cardPhrases }, null, settings.helpLanguage, undefined),
            clicked,
          )
        : clicked;
      const phrase = clicked.active === null ? undefined : phrases.phrases[clicked.active];
      if (phrase && !saved) {
        saved = true;
        void (options.saveLookup ?? saveLookup)({
          text,
          spans: phrase.spans,
          lemma: phrase.lemma,
          meaning: phrase.meaning,
          explanation: phrase.explanation,
          pageLanguage: settings.language,
          helpLanguage: settings.helpLanguage,
          url: url ?? null,
        });
      }
      post({
        type: 'card',
        index,
        label: uiText().card.label(settings.level, local ? uiText().card.onThisComputer : uiText().card.cloud),
        content: {
          kind: 'done',
          text: simplified,
          lang: settings.language,
          help,
        },
      });
    };
    const range = local && settings.helpLanguage !== 'en' ? sentenceSpanAt(text, word.start) : null;
    if (range) {
      // Quick, beside the model's answer; without a Translator the card simply has no sentence.
      void translate(text.slice(range.start, range.end).trim(), settings.language, settings.helpLanguage).then(
        (translated) => {
          sentence = translated;
          if (shown) show(shown.phrases, shown.asked);
        },
        () => {},
      );
    }

    const key = phrasesKey(settings, state.site, text);
    const known = await knownPhrases(key);
    if (phraseIndexAt(known, word.start) >= 0) {
      show({ status: 'done', phrases: known }, false);
      return;
    }
    show({ status: 'loading', phrases: known }, false);
    const running = lookups.get(key);
    if (running && !waited) {
      // The lookup on its way may cover this word too; if not, ask once more, naming it.
      await running.catch(() => undefined);
      await explain(index, offset, original, true);
      return;
    }

    const asking: ClickedOptions = {
      level: settings.level,
      language: settings.language,
      helpLanguage: settings.helpLanguage,
      showPlace: clickedRequestFor(settings.provider).showPlace,
      signal: controller.signal,
      priority: 'user',
    };
    const gate = { site: state.site, mayStillSend: () => !controller.signal.aborted && settingsVersion === version };
    const provider = providerFor(settings, credential, gate, options);
    const lookup: Promise<LocatedPhrase[]> = local
      ? (options.explainLocal ?? explainLocalWord)(
          provider,
          translate,
          text,
          word.start,
          asking,
          known,
        )
      : (options.analyze ?? analyzePhrases)(
          provider,
          text,
          { ...asking, focus: word.start, ...clickedRequestFor(settings.provider) },
          known,
        ).then((result) => result.phrases);
    lookups.set(key, lookup);
    try {
      const found = await lookup;
      const phrases = await atomically('pageCardAnswers', async () => {
        const all = await phrasesItem.getValue();
        const merged = mergePhrases(all.find(([entry]) => entry === key)?.[1] ?? known, found);
        await phrasesItem.setValue(rememberAnswer(all, key, merged));
        return merged;
      });
      show({ status: 'done', phrases }, true);
    } catch (error) {
      if (controller.signal.aborted) return;
      const described = describeSimplifyError(error);
      show(
        {
          status: 'error',
          phrases: known,
          message: described?.message ?? uiText().card.settingsChangedWord,
        },
        true,
      );
    } finally {
      if (lookups.get(key) === lookup) lookups.delete(key);
    }
  }
}

/**
 * The local model's help for a clicked word, as in the side panel (usePhraseHelp):
 * only the clicked word, so the answer is short. For a help language other
 * than English the model writes English and Chrome translates it, checked
 * against the translated sentence ("combined", the best way measured in
 * reports/2026-12-12-clicked-word-B1-tr.md); without a Translator the model
 * writes the help language itself.
 */
export async function explainLocalWord(
  provider: ChatProvider,
  translate: TranslateText,
  text: string,
  focus: number,
  options: ClickedOptions,
  known: LocatedPhrase[],
): Promise<LocatedPhrase[]> {
  if (options.helpLanguage === 'en') {
    return (await analyzePhrases(provider, text, { ...options, focus, scope: 'clicked' }, known)).phrases;
  }
  const result = await explainClicked(provider, translate, text, focus, 'combined', options);
  return result.phrase ? [result.phrase] : [];
}

async function knownPhrases(key: string): Promise<LocatedPhrase[]> {
  return (await phrasesItem.getValue()).find(([entry]) => entry === key)?.[1] ?? [];
}
