import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { browser } from 'wxt/browser';
import { afterLoad, rememberArticle } from '@/lib/extract/auto-read';
import type { GuessedLanguage } from '@/lib/extract/language';
import { choosePageLanguage } from '@/lib/extract/page-language';
import { isActionClickedMessage } from '@/lib/extract/messages';
import { countParagraphs, splitPastedText } from '@/lib/extract/paragraphs';
import { findTab, readPage } from '@/lib/extract/read-page';
import { hasSiteAccess, removeSiteAccess, requestSiteAccess, siteMatchPattern } from '@/lib/extract/site-access';
import { panelInFront, panelTabId } from '@/lib/panel-tab';
import type { LocalModelId } from '@/lib/local/models';
import { disconnectChatGpt, type ChatGptConnection } from '@/lib/providers/chatgpt-session';
import { ERROR_LINKS, type ErrorLink } from '@/lib/providers/errors';
import type { Article, ReadPageError } from '@/lib/extract/types';
import {
  cloudModelName,
  readingSettings,
  toolbarOpensWindow,
  runsOnDevice,
  usesBuiltInModel,
  type HelpLanguage,
  type PageLanguage,
  type ProviderId,
  type ReadingSettings,
  type Settings,
} from '@/lib/settings/schema';
import { listOf, type UiText } from '@/lib/i18n';
import { updateSettings } from '@/lib/settings/storage';
import { allowCloudSite, cloudPermission, cloudSiteLabel, cloudSource, type CloudPermission } from '@/lib/settings/cloud-sites';
import { rememberSiteLanguage } from '@/lib/settings/site-languages';
import type { ParagraphState } from '@/lib/simplify/queue';
import { GoogleTranslateLink } from '../components/GoogleTranslateLink';
import { ReadableText } from '../components/ReadableText';
import { PlanNote } from '../components/ConnectChatGpt';
import { ErrorHelpLink } from '../components/ErrorHelpLink';
import { ReadyStep } from '../components/ReadyStep';
import { SETUP_STEPS, SetupChoice } from '../components/SetupChoice';
import { SlowNotice } from '../components/SlowNotice';
import { SmallerModelOffer } from '../components/SmallerModelOffer';
import { StartSteps } from '../components/StartSteps';
import { ElsewhereNotice } from '../components/ElsewhereNotice';
import { useCloudSites } from '../hooks/useCloudSites';
import { useEngineStatus } from '../hooks/useLocalModel';
import { useOriginals, type Originals } from '../hooks/useOriginals';
import { usePageCards, type PageCards } from '../hooks/usePageCards';
import { usePhraseHelp, type PhraseHelp } from '../hooks/usePhraseHelp';
import { useSimplification, type Simplification } from '../hooks/useSimplification';
import { useUiText } from '../ui-text';

interface ReaderViewProps {
  settings: Settings;
  /** Of the chosen provider (see settings/credential.ts). */
  credential: string;
  /** A cloud key or a ChatGPT connection is here, whichever provider is chosen. */
  cloudReady: boolean;
  chatGpt: ChatGptConnection;
  localModels: LocalModelId[];
  setupComplete: boolean;
  onOpenSettings: () => void;
  /** The language of the article being read, for the label at the top of the panel; null without one. */
  onPageLanguage?: (page: PageLanguageControl | null) => void;
}

/** The article's language, and how the reader corrects it. */
export interface PageLanguageControl {
  language: PageLanguage;
  choose: (language: PageLanguage) => void;
}

type ReaderState =
  /** `noAccess`: Chrome does not let ReadDial read the page in the tab, so only the toolbar button helps. */
  | { status: 'idle'; noAccess?: boolean }
  | { status: 'reading' }
  /** A home or section page, found while reading by itself: nothing is simplified. */
  | { status: 'list' }
  | { status: 'error'; error: ReadPageError; detail?: string; page?: Article }
  | { status: 'ready'; article: Article };

/** Wait after a page loaded, before it is read by itself. */
const AFTER_LOAD_MS = 700;

/** Chrome refuses to let ReadDial read this page: trying again from the panel cannot work. */
function isRefused(error: ReadPageError): boolean {
  return error === 'no-access' || error === 'restricted';
}

/** `press`: what the reader clicks to let ReadDial read the page. */
function errorMessage(t: UiText, error: ReadPageError, press: string): string {
  switch (error) {
    case 'restricted':
      return t.reader.errorRestricted;
    case 'no-access':
      return t.reader.errorNoAccess(press);
    case 'no-article':
      return t.reader.errorNoArticle;
    case 'failed':
      return t.reader.errorFailed;
  }
}

export function ReaderView({
  settings,
  credential,
  cloudReady,
  chatGpt,
  localModels,
  setupComplete,
  onOpenSettings,
  onPageLanguage,
}: ReaderViewProps) {
  const t = useUiText();
  const [state, setState] = useState<ReaderState>({ status: 'idle' });
  const article = state.status === 'ready' ? state.article : null;
  // In cloud mode nothing from a site is sent before the reader allowed that
  // site once. Pasted text is sent when the note next to the paste box said so,
  // and otherwise asked about: a provider change, here or in another window,
  // must not send what was pasted to stay on this computer, or to go to another
  // cloud. A page without a web address is never sent.
  const cloudSites = useCloudSites(settings.provider);
  const cloud = !runsOnDevice(settings);
  const [pasteAllowed, setPasteAllowed] = useState<{ article: Article; provider: ProviderId } | null>(null);
  const permission: CloudPermission | null =
    cloud && article
      ? cloudPermission(
          article,
          settings.provider,
          cloudSites,
          pasteAllowed?.article === article && pasteAllowed.provider === settings.provider,
        )
      : null;
  // Each page is simplified in the language its words are in, among the ones
  // the reader reads (see page-language.ts). A page clearly in another language
  // is shown as it is, until the reader asks for it anyway or picks a language
  // at the top of the panel.
  const readingKey = settings.readingLanguages.join(',');
  const choice = useMemo(
    () => (article ? choosePageLanguage(articleText(article), article.lang, settings.readingLanguages) : null),
    // readingKey stands for settings.readingLanguages, a new array on every settings change.
    [article, readingKey],
  );
  const textLanguage = choice?.other ?? null;
  const [chosen, setChosen] = useState<{ article: Article; language: PageLanguage } | null>(null);
  const language: PageLanguage =
    chosen !== null && chosen.article === article ? chosen.language : (choice?.language ?? settings.readingLanguages[0] ?? 'nl');
  const reading = useMemo(() => readingSettings(settings, language), [settings, language]);
  const [anyway, setAnyway] = useState<Article | null>(null);
  const wrongLanguage = textLanguage !== null && anyway !== article ? textLanguage : null;
  const choose = useCallback(
    (next: PageLanguage) => {
      if (!article) return;
      setChosen({ article, language: next });
      // Picking a language for a page in another one is asking for it anyway.
      if (textLanguage !== null) setAnyway(article);
    },
    [article, textLanguage],
  );
  useEffect(() => {
    onPageLanguage?.(article ? { language, choose } : null);
  }, [article, language, choose, onPageLanguage]);
  // The small window then knows an allowed site's language without looking (site-languages.ts).
  useEffect(() => {
    if (!article || !choice?.sure || choice.other !== null) return;
    const source = cloudSource(article);
    if (source.kind === 'site') void rememberSiteLanguage(source.site, choice.language).catch(() => {});
  }, [article, choice]);
  const cloudAllowed = !cloud || permission === 'allowed';
  const askCloud = setupComplete && !wrongLanguage && typeof permission === 'object' ? (permission?.ask ?? null) : null;
  const cloudBlocked = setupComplete && !wrongLanguage && permission === 'never';
  const simplification = useSimplification(article, reading, credential, setupComplete && cloudAllowed && !wrongLanguage, article !== null && anyway === article);
  const originals = useOriginals(article);
  const phraseHelp = usePhraseHelp(simplification.provider, reading, article, credential);
  const pageCards = usePageCards(
    article,
    simplification,
    reading,
    phraseHelp,
    !setupComplete
      ? t.reader.pageHelpBlockedSetup
      : wrongLanguage
        ? t.reader.pageHelpBlockedLanguage(t.languages[wrongLanguage], readingNames(t, settings))
        : askCloud?.kind === 'site'
        ? t.reader.pageHelpBlockedSite(cloudSiteLabel(askCloud.site))
        : cloudBlocked
          ? t.reader.pageHelpBlockedNoSite
          : null,
  );
  // The help on the page comes with every article, unless the reader turned it
  // off. Not before setup, and not on a page that is not simplified anyway.
  // "Choose text on the page" turns it on for that page in any case.
  const [pickOn, setPickOn] = useState<Article | null>(null);
  const pageHelp =
    article !== null &&
    pageCards.available &&
    ((settings.pageHelp && setupComplete && !wrongLanguage && !cloudBlocked) || pickOn === article);
  const { start: startPageCards, stop: stopPageCards } = pageCards;
  useEffect(() => {
    if (pageHelp) startPageCards();
    else stopPageCards(); // also when it was turned off in another window
  }, [pageHelp, article, startPageCards, stopPageCards]);
  // The tab went to a page that ReadDial may not read yet: its article stays, and says so.
  const [leftPage, setLeftPage] = useState<Article | null>(null);
  const press = toolbarOpensWindow(settings, setupComplete) ? t.reader.pressButtonAndPanel : t.reader.pressButton;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const pasteId = useId();
  // Setup, then its last step (how to read), and only then the reader: until
  // "Start reading" the panel shows nothing else. An article read meanwhile
  // is kept and shown then. A reader who finished setup before and now picked a
  // model that is not ready goes on reading the original below its step.
  const wentThroughSetup = useRef(!setupComplete);
  if (!setupComplete) wentThroughSetup.current = true;
  const showReady = setupComplete && !settings.readerTipSeen;
  const showReader = settings.readerTipSeen;
  // OpenAI does not accept this ChatGPT account: setup goes back to the choice between the ways.
  const [chooseAgain, setChooseAgain] = useState(false);

  // The panel reads by itself: when it opens (a click on the toolbar button
  // opened it, and gave access to the tab), on another click on that button,
  // and when the reader goes to another article in the tab they are reading.
  // That last one works as long as Chrome gives access: on the same site, or
  // on sites with "Read … automatically".
  const restartCards = () => {
    // Also called while the cards work: frames in the page (ads) finish loading too.
    if (pageHelp && pageCards.status.kind !== 'on' && pageCards.status.kind !== 'starting') startPageCards();
  };
  const latest = useRef({ state, article, restartCards });
  latest.current = { state, article, restartCards };
  useEffect(() => {
    void handleReadPage('opened');

    const onMessage = (message: unknown) => {
      if (!isActionClickedMessage(message)) return;
      // The message reaches the panels of all tabs; only the clicked tab's reads it.
      void findTab(panelTabId).then((tab) => {
        const now = latest.current;
        if (tab?.id !== message.tabId || now.state.status === 'reading') return;
        // This page is shown already: a new read would only simplify it all again.
        if (now.article && afterLoad(now.article, tab) === 'restart-cards') {
          setLeftPage(null);
          now.restartCards();
        } else void handleReadPage('clicked');
      });
    };

    /** A page loaded while the reader was in another tab: looked at when they are back. */
    let missed = false;
    const checkPage = (tabId: number | undefined) =>
      void findTab(panelTabId).then((tab) => {
        const now = latest.current;
        if (!tab || (tabId !== undefined && tab.id !== tabId) || now.state.status === 'reading') return;
        if (!tab.active) {
          missed = true;
          return;
        }
        missed = false;
        const next = afterLoad(now.article, tab);
        if (next === 'read') void handleReadPage('moved');
        else if (next === 'restart-cards') {
          setLeftPage(null);
          now.restartCards();
        } else if (next === 'no-access') {
          if (now.article) setLeftPage(now.article);
          // Whatever was said about the page before no longer holds.
          else setState({ status: 'idle', noAccess: true });
        }
      });

    const timers = new Map<number, ReturnType<typeof setTimeout>>();
    const onUpdated = (tabId: number, change: { status?: string }) => {
      if (change.status !== 'complete') return;
      clearTimeout(timers.get(tabId));
      // Some sites change the address first and the text a moment later.
      const timer = setTimeout(() => {
        timers.delete(tabId);
        checkPage(tabId);
      }, AFTER_LOAD_MS);
      timers.set(tabId, timer);
    };

    browser.runtime.onMessage.addListener(onMessage);
    browser.tabs.onUpdated.addListener(onUpdated);
    const unwatch = panelInFront.subscribe(() => {
      if (missed && panelInFront.get()) checkPage(undefined);
    });
    return () => {
      unwatch();
      for (const timer of timers.values()) clearTimeout(timer);
      browser.runtime.onMessage.removeListener(onMessage);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  // Only the newest read or paste may fill the panel: a slow read that ends
  // after the reader pasted text, or read again, is thrown away.
  const latestRef = useRef(0);
  const recentRef = useRef<Article[]>([]);

  /**
   * - "asked": the reader clicked "Read this page"; whatever is there is shown.
   * - "clicked": the toolbar button, with the panel open.
   * - "opened": the panel just opened. Nobody asked for this very page, so a
   *   page that cannot be read is no error.
   * - "moved": another page in the same tab. What is shown stays until there is
   *   a new article, so a visit to the home page does not throw it away.
   */
  async function handleReadPage(why: 'asked' | 'clicked' | 'opened' | 'moved') {
    const request = ++latestRef.current;
    const before = latest.current.state;
    if (why !== 'moved') setState({ status: 'reading' });
    try {
      const result = await readPage(panelTabId);
      if (request !== latestRef.current) return;
      if (result.ok && (!result.list || why === 'asked')) {
        setState({ status: 'ready', article: rememberArticle(recentRef.current, result.article) });
        setLeftPage(null);
        setPasteOpen(false);
      } else if (result.ok) {
        if (why !== 'moved' || before.status !== 'ready') setState({ status: 'list' });
      } else if (why === 'moved') {
        return;
      } else if (why === 'opened' && result.error !== 'no-article') {
        setState({ status: 'idle', noAccess: isRefused(result.error) });
      } else {
        setState({ status: 'error', error: result.error, detail: result.detail, page: result.page });
        setPasteOpen(false);
      }
    } catch (error) {
      if (request !== latestRef.current) return;
      if (why === 'moved') return;
      setState({
        status: 'error',
        error: 'failed',
        detail: error instanceof Error ? error.message : String(error),
      });
      setPasteOpen(false);
    }
  }

  /** No article was found: the reader clicks the text on the page instead. */
  function handlePickOnPage(page: Article) {
    latestRef.current += 1;
    setState({ status: 'ready', article: page });
    setPickOn(page);
    setPasteOpen(false);
  }

  function handleUsePastedText() {
    const blocks = splitPastedText(pasteText);
    if (blocks.length === 0) return;
    latestRef.current += 1;
    setState({
      status: 'ready',
      article: {
        source: 'paste',
        title: t.paste.pastedTitle,
        url: null,
        siteName: null,
        lang: '',
        blocks,
        // Only when the note with the cloud as destination was on screen.
        ...(setupComplete && !runsOnDevice(settings) && { pastedFor: settings.provider }),
      },
    });
    setPasteOpen(false);
  }

  return (
    <section className="view reader">
      {!setupComplete && (
        <SetupChoice
          settings={settings}
          cloudReady={cloudReady}
          chatGpt={chatGpt}
          localModels={localModels}
          onOpenSettings={onOpenSettings}
          chooseAgain={chooseAgain && !settings.readerTipSeen}
        />
      )}

      {setupComplete && <SlowNotice settings={settings} onOpenSettings={onOpenSettings} />}
      {setupComplete && <SmallerModelOffer settings={settings} />}
      {setupComplete && usesBuiltInModel(settings) && <ElsewhereNotice model={settings.localModel} />}

      {/* In setup its last step says this. */}
      {setupComplete && showReader && settings.provider === 'chatgpt' && chatGpt.firstUse && <PlanNote closable />}

      {showReady && (
        <ReadyStep
          settings={settings}
          credential={credential}
          afterSetup={wentThroughSetup.current}
          step={{ n: SETUP_STEPS, total: SETUP_STEPS }}
          onChooseOther={() => {
            setChooseAgain(true);
            void disconnectChatGpt();
          }}
        />
      )}

      {/* Pasting has a screen of its own, so the box does not push the article down. */}
      {showReader && pasteOpen && (
        <div className="paste" role="region" aria-labelledby={`${pasteId}-title`}>
          <div className="paste-head">
            <button type="button" className="link-button" onClick={() => setPasteOpen(false)}>
              {t.paste.back}
            </button>
            <h2 className="paste-title" id={`${pasteId}-title`}>
              {t.paste.title}
            </h2>
          </div>
          {setupComplete && <p className="hint paste-destination">{pasteDestination(t, settings)}</p>}
          <label className="visually-hidden" htmlFor={`${pasteId}-text`}>
            {t.paste.label}
          </label>
          <textarea
            id={`${pasteId}-text`}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={14}
            placeholder={t.paste.placeholder}
            autoFocus
          />
          <button
            type="button"
            className="button"
            onClick={handleUsePastedText}
            disabled={pasteText.trim() === ''}
          >
            {t.paste.show}
          </button>
        </div>
      )}

      {showReader && !pasteOpen && state.status === 'error' && (
        <div className="notice error-notice" role="alert">
          <p>{errorMessage(t, state.error, press)}</p>
          {state.detail && <p className="hint">{t.reader.details(state.detail)}</p>}
          {state.page?.url && (
            <button type="button" className="button secondary" onClick={() => handlePickOnPage(state.page as Article)}>
              {t.reader.choosePageText}
            </button>
          )}
        </div>
      )}

      {showReader && !pasteOpen && state.status === 'reading' && <p className="placeholder">{t.reader.reading}</p>}

      {showReader && !pasteOpen && state.status === 'idle' && (
        <StartSteps settings={settings} setupComplete={setupComplete} />
      )}

      {showReader && !pasteOpen && state.status === 'list' && (
        <p className="placeholder" role="status">
          {t.reader.list}
        </p>
      )}

      {/* With an article shown, these two are in its "More" menu. */}
      {showReader && !pasteOpen && (state.status === 'idle' || state.status === 'list' || state.status === 'error') && (
        <div className="reader-actions">
          {!(state.status === 'idle' && state.noAccess) && !(state.status === 'error' && isRefused(state.error)) && (
            <button type="button" className="button" onClick={() => void handleReadPage('asked')}>
              {t.reader.readPage}
            </button>
          )}
          <button type="button" className="button secondary" onClick={() => setPasteOpen(true)}>
            {t.reader.pasteText}
          </button>
        </div>
      )}

      {showReader && !pasteOpen && state.status === 'ready' && (
        <ArticleView
          article={state.article}
          settings={reading}
          simplification={simplification}
          originals={originals}
          phraseHelp={phraseHelp}
          pageCards={pageCards}
          setupComplete={setupComplete}
          localModel={localModels.includes(settings.localModel) ? settings.localModel : localModels[0]}
          askCloud={askCloud}
          cloudBlocked={cloudBlocked}
          textLanguage={textLanguage}
          wrongLanguage={wrongLanguage}
          leftPage={leftPage === state.article}
          press={press}
          onSimplifyAnyway={() => setAnyway(state.article)}
          onAllowPaste={() => setPasteAllowed({ article: state.article, provider: settings.provider })}
          onReadPage={() => void handleReadPage('asked')}
          onPaste={() => setPasteOpen(true)}
        />
      )}
    </section>
  );
}

/** "Dutch and English": the languages the reader reads. */
function readingNames(t: UiText, settings: Settings): string {
  return listOf(t, settings.readingLanguages.map((code) => t.languages[code]));
}

/** The article's paragraphs as one text, to tell its language. */
function articleText(article: Article): string {
  return article.blocks
    .filter((block) => block.kind === 'paragraph')
    .map((block) => block.text)
    .join('\n');
}

/** Said next to the paste box, so nobody pastes private text without knowing where it goes. */
function pasteDestination(t: UiText, settings: Settings): string {
  if (runsOnDevice(settings)) return t.paste.staysHere;
  return settings.provider === 'chatgpt' ? t.chatgpt.pasteGoes : t.paste.goesToCloud(settings.model);
}

function ArticleView({
  article,
  settings,
  simplification,
  originals,
  phraseHelp,
  pageCards,
  askCloud,
  cloudBlocked,
  textLanguage,
  wrongLanguage,
  leftPage,
  press,
  onSimplifyAnyway,
  onAllowPaste,
  onReadPage,
  onPaste,
  setupComplete,
  localModel,
}: {
  article: Article;
  setupComplete: boolean;
  /** A local model that is here already, to go on with when the cloud stops. */
  localModel: LocalModelId | undefined;
  settings: ReadingSettings;
  simplification: Simplification;
  originals: Originals;
  phraseHelp: PhraseHelp;
  pageCards: PageCards;
  /** What to ask about before anything is sent to the cloud: this site, or this pasted text. */
  askCloud: { kind: 'paste' } | { kind: 'site'; site: string } | null;
  /** Cloud mode, but the page has no web address to ask about: nothing is sent. */
  cloudBlocked: boolean;
  /** The language the text clearly is in, when it is not the one being learned. */
  textLanguage: GuessedLanguage | null;
  /** The same, while simplifying is held back for it. */
  wrongLanguage: GuessedLanguage | null;
  /** The tab shows another page now, which ReadDial may not read yet. */
  leftPage: boolean;
  /** What the reader clicks to have that page read. */
  press: string;
  onSimplifyAnyway: () => void;
  onAllowPaste: () => void;
  onReadPage: () => void;
  onPaste: () => void;
}) {
  const t = useUiText();
  const paragraphs = countParagraphs(article.blocks);
  const limit = settings.limits.maxParagraphsPerPage;
  const host = article.url ? safeHost(article.url) : null;
  const target = t.languages[settings.language];
  const pageLang = article.lang.toLowerCase();
  // The page's own label, when the words themselves do not tell.
  const labelledOther = textLanguage === null && pageLang !== '' && !pageLang.startsWith(settings.language);
  const { states, indices, provider } = simplification;
  // The language of the page text, so screen readers pronounce it right.
  const originalLang = textLanguage ?? (article.lang || settings.language);
  const bodyRef = useRef<HTMLDivElement>(null);
  useOnScreen(bodyRef, article, simplification.prioritize);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  const counts = countStates(simplification);
  const pageHelpShown = pageCards.available && setupComplete && !wrongLanguage;

  // One line instead of many: the details are one click away, behind "ⓘ".
  const progress =
    provider && indices.length > 0
      ? simplification.paused && counts.pending > 0
        ? t.article.paused(counts.done, indices.length)
        : counts.pending > 0
        ? t.article.simplifying(counts.done, indices.length)
        : t.article.simplified(counts.done, indices.length)
      : paragraphs > 0
        ? t.article.paragraphs(paragraphs)
        : null;
  const where = provider
    ? provider.sendsTextOffDevice
      ? t.article.inTheCloud
      : t.article.onThisComputer
    : t.article.details;

  const menuItems: MenuItem[] = [
    // Nothing for the page itself when the tab went to one ReadDial may not read: reading it would only lose this article.
    ...(leftPage ? [] : [{ label: article.source === 'page' ? t.reader.readAgain : t.reader.readPage, onSelect: onReadPage }]),
    { label: t.reader.pasteText, onSelect: onPaste },
  ];
  if (pageHelpShown && !leftPage) {
    const on = pageCards.status.kind === 'on';
    menuItems.push({
      label: on ? t.article.pageHelpOff : t.article.pageHelpOn,
      // Turning it on starts it on this page too; when it was on already, this page is tried again.
      onSelect: () => {
        if (on) {
          pageCards.stop();
          void updateSettings({ pageHelp: false });
        } else if (settings.pageHelp) pageCards.start();
        else void updateSettings({ pageHelp: true });
      },
    });
  }

  return (
    <article className="article">
      {leftPage && host && (
        <div className="notice other-page" role="status">
          <p>
            {t.reader.otherPage}
            <strong>{host}</strong>
            {t.reader.otherPageEnd}
          </p>
          <p className="hint">{t.reader.otherPageHow(press)}</p>
        </div>
      )}
      <header className="article-header">
        <h2 className="article-title">{article.title}</h2>
        <div className="status-row">
          <p className="hint status-line" aria-live="polite">
            {[article.siteName ?? host, progress].filter(Boolean).join(' · ')}
            {(article.siteName ?? host ?? progress) && ' · '}
            <button
              type="button"
              className="info-toggle"
              aria-expanded={infoOpen}
              aria-controls={infoId}
              onClick={() => setInfoOpen((open) => !open)}
            >
              {where} <span aria-hidden="true">ⓘ</span>
            </button>
          </p>
          <div className="article-tools">
            {/* Reading starts by itself; this stops it for this article (and the spending, in the cloud). */}
            {provider && indices.length > 0 && counts.pending > 0 && (
              <button
                type="button"
                className="tool-button"
                onClick={simplification.paused ? simplification.resume : simplification.pause}
              >
                {simplification.paused ? t.article.resume : t.article.pause}
              </button>
            )}
            {provider && indices.length > 0 && (
              <button
                type="button"
                className="tool-button"
                aria-pressed={originals.showAll}
                onClick={() => originals.setShowAll(!originals.showAll)}
              >
                {t.article.originals}
              </button>
            )}
            <MoreMenu items={menuItems} />
          </div>
        </div>
        <div className="info-box" id={infoId} hidden={!infoOpen}>
          {provider && !provider.sendsTextOffDevice && (
            <p>{t.article.infoLocal(provider.label)}</p>
          )}
          {provider?.sendsTextOffDevice && (
            <p>
              {t.article.infoCloud(
                provider.label,
                cloudModelName(settings),
                simplification.sent.characters.toLocaleString(settings.helpLanguage),
                simplification.sent.requests,
              )}
            </p>
          )}
          {!provider && <p>{t.article.infoNothing}</p>}
          {phraseHelp.available && (
            <p>
              {t.article.infoWords}
              {phraseHelp.sentences && t.article.infoChromeTranslates}
            </p>
          )}
          {article.source === 'page' && article.url && <SiteAccess url={article.url} />}
          {pageHelpShown && <PageCardsInfo pageCards={pageCards} />}
        </div>
        {pageHelpShown && pageCards.status.kind === 'error' && (
          <p className="hint" role="alert">
            {pageCards.status.message}
          </p>
        )}
        {labelledOther && (
          <p className="hint">{t.article.labelledOther(article.lang, target)}</p>
        )}
        {wrongLanguage && (
          <div className="notice" role="status">
            <p>{t.article.wrongLanguage(t.languages[wrongLanguage], readingNames(t, settings))}</p>
            <button type="button" className="button secondary" onClick={onSimplifyAnyway}>
              {t.article.simplifyAnyway}
            </button>
          </div>
        )}
        {/* The local model has no such limit: it follows the reader. */}
        {provider?.sendsTextOffDevice && paragraphs > limit && (
          <p className="hint">{t.article.longPage(limit)}</p>
        )}
        {article.tables !== undefined && article.tables > 0 && (
          <p className="hint">{t.article.tables(article.tables, pageCards.status.kind === 'on')}</p>
        )}
        {article.source === 'page' && article.url && <SiteAccess url={article.url} />}
        {askCloud?.kind === 'site' && (
          <CloudConsent site={askCloud.site} settings={settings} paragraphs={Math.min(paragraphs, limit)} />
        )}
        {askCloud?.kind === 'paste' && <PasteConsent settings={settings} onAllow={onAllowPaste} />}
        {cloudBlocked && (
          <div className="notice" role="status">
            <p>{t.article.noSite}</p>
          </div>
        )}
        {provider && paragraphs > 0 && <SimplifyProblems simplification={simplification} counts={counts} localModel={localModel} />}
      </header>

      <div ref={bodyRef}>
        {article.blocks.map((block, index) => {
          if (block.kind === 'heading') {
            return (
              <h3 key={index} className="article-heading">
                {block.text}
              </h3>
            );
          }
          const state = states[index];
          return (
            <div key={index} data-block={index}>
              {state ? (
                <SimplifiedParagraph
                  original={block.text}
                  state={state}
                  lang={settings.language}
                  originalLang={originalLang}
                  originalShown={originals.isShown(index)}
                  helpLanguage={settings.helpLanguage}
                  phraseHelp={phraseHelp}
                  onToggleOriginal={() => originals.toggle(index)}
                  onRetry={() => simplification.retry(index)}
                  onStartNow={() => simplification.startNow(index)}
                />
              ) : (
                <ReadableText
                  text={block.text}
                  lang={originalLang}
                  helpLanguage={settings.helpLanguage}
                  phraseHelp={phraseHelp}
                />
              )}
            </div>
          );
        })}
      </div>
    </article>
  );
}

/**
 * Reports the paragraphs on screen (and half a screen below), so those are
 * simplified first: the reader starts where they are, not at the top.
 */
function useOnScreen(
  bodyRef: RefObject<HTMLDivElement | null>,
  article: Article,
  report: (indices: number[]) => void,
) {
  const reportRef = useRef(report);
  reportRef.current = report;
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof IntersectionObserver === 'undefined') return;
    const onScreen = new Set<number>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.block);
          if (entry.isIntersecting) onScreen.add(index);
          else onScreen.delete(index);
        }
        // Wait until scrolling stops, so a fast scroll does not reorder the line many times.
        clearTimeout(timer);
        timer = setTimeout(() => reportRef.current([...onScreen].sort((a, b) => a - b)), 200);
      },
      { rootMargin: '0px 0px 50% 0px' },
    );
    for (const element of body.querySelectorAll('[data-block]')) observer.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [bodyRef, article]);
}

/** What the simplified paragraph in a card on the page does now. On and off are in the "More" menu. */
function PageCardsInfo({ pageCards }: { pageCards: PageCards }) {
  const t = useUiText();
  const { status } = pageCards;
  if (status.kind === 'starting') return <p>{t.article.pageHelpStarting}</p>;
  if (status.kind !== 'on') return <p>{t.article.pageHelpIsOff}</p>;
  return (
    <p>
      {status.total === 0
        ? t.article.pageHelpAnyText
        : status.found === 0
          ? t.article.pageHelpNoneFound
          : t.article.pageHelpFound(status.found, status.total)}
    </p>
  );
}

interface MenuItem {
  label: string;
  onSelect: () => void;
}

/** The article's less used actions, behind one small button. */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const t = useUiText();
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="tool-button"
        aria-label={t.article.more}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        ⋯
      </button>
      <div className="menu" id={id} hidden={!open}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              setOpen(false);
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Asked once per site in cloud mode, before any text of it leaves the computer. */
function CloudConsent({ site, settings, paragraphs }: { site: string; settings: Settings; paragraphs: number }) {
  const t = useUiText();
  const label = cloudSiteLabel(site);
  return (
    <div className="notice cloud-consent" role="region" aria-label={t.consent.region}>
      <p>
        {settings.provider === 'chatgpt' ? (
          t.chatgpt.consentSite(label)
        ) : (
          <>
            {t.consent.site(label)}
            <strong>{settings.model}</strong>.{' '}
          </>
        )}
        {t.consent.thisPage(paragraphs)}
      </p>
      <div className="consent-actions">
        <button type="button" className="button" onClick={() => void allowCloudSite(settings.provider, site)}>
          {t.consent.allow(label)}
        </button>
      </div>
      <p className="hint">{t.consent.siteHint(label)}</p>
    </div>
  );
}

/** Asked when pasted text was opened to stay on this computer and a cloud model was set up after that. */
function PasteConsent({ settings, onAllow }: { settings: Settings; onAllow: () => void }) {
  const t = useUiText();
  return (
    <div className="notice cloud-consent" role="region" aria-label={t.consent.region}>
      {settings.provider === 'chatgpt' ? (
        <p>{t.chatgpt.consentPaste}</p>
      ) : (
        <p>
          {t.consent.paste}
          <strong>{settings.model}</strong>
          {t.consent.pasteEnd}
        </p>
      )}
      <div className="consent-actions">
        <button type="button" className="button" onClick={onAllow}>
          {t.consent.sendThis}
        </button>
      </div>
      <p className="hint">{t.consent.pasteHint}</p>
    </div>
  );
}

/** Offers lasting access to this one site, so new pages there need no toolbar click. */
function SiteAccess({ url }: { url: string }) {
  const t = useUiText();
  const [granted, setGranted] = useState<boolean | null>(null);
  const host = safeHost(url);

  useEffect(() => {
    let active = true;
    setGranted(null);
    hasSiteAccess(url)
      .then((value) => active && setGranted(value))
      .catch(() => active && setGranted(null));
    return () => {
      active = false;
    };
  }, [url]);

  if (!host || !siteMatchPattern(url) || granted === null) return null;

  if (granted) {
    return (
      <p className="hint">
        {t.article.siteAccessOn(host)}{' '}
        <button type="button" className="link-button" onClick={() => void removeSiteAccess(url).then((removed) => removed && setGranted(false))}>
          {t.article.remove}
        </button>
      </p>
    );
  }

  return (
    <p className="hint">
      <button
        type="button"
        className="link-button"
        // Chrome only shows its permission prompt when this runs straight from the click.
        onClick={() => void requestSiteAccess(url).then(setGranted).catch(() => setGranted(false))}
      >
        {t.article.alwaysAllow(host)}
      </button>
      {t.article.alwaysAllowWhy}
    </p>
  );
}

interface StateCounts {
  done: number;
  error: number;
  pending: number;
  /** Where the reader can do something about a failure: no credit, or the plan's limit. */
  link?: ErrorLink;
  /** What stopped every paragraph at once, such as an Ollama that is closed. */
  stopped?: string;
}

function countStates({ states, indices }: Simplification): StateCounts {
  const counts: StateCounts = { done: 0, error: 0, pending: 0 };
  for (const index of indices) {
    const state = states[index];
    if (state?.status === 'done') counts.done++;
    else if (state?.status === 'error') {
      counts.error++;
      if (state.link) counts.link = state.link;
      if (state.sayOnce) counts.stopped = state.message;
    } else counts.pending++;
  }
  return counts;
}

/** What the reader must see or can act on: failed paragraphs and a model that is still loading. */
function SimplifyProblems({
  simplification,
  counts,
  localModel,
}: {
  simplification: Simplification;
  counts: StateCounts;
  localModel: LocalModelId | undefined;
}) {
  const t = useUiText();
  const { retryFailed } = simplification;
  const engine = useEngineStatus();
  if (counts.error === 0 && !(counts.pending > 0 && (engine.kind === 'loading' || engine.kind === 'preparing'))) {
    return null;
  }

  // ReadDial never goes on with OpenRouter by itself: that costs money and sends the text elsewhere.
  if (counts.error > 0 && counts.link === 'usage') {
    return (
      <div className="notice error-notice" role="alert">
        <p>
          <strong>{t.chatgpt.limit}</strong>
          {t.chatgpt.limitWhat}
        </p>
        <div className="notice-actions">
          <a className="button" href={ERROR_LINKS.usage.url} target="_blank" rel="noreferrer">
            {t.chatgpt.manageUsage} ↗
          </a>
          <button type="button" className="button secondary" onClick={retryFailed}>
            {t.article.tryAgain}
          </button>
          {localModel && (
            <button
              type="button"
              className="link-button"
              onClick={() => void updateSettings({ provider: 'webllm', localModel })}
            >
              {t.chatgpt.goOnLocal}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (counts.stopped) {
    return (
      <div className="notice error-notice" role="alert">
        <p>{counts.stopped}</p>
        <button type="button" className="button secondary" onClick={retryFailed}>
          {t.article.tryAgain}
        </button>
      </div>
    );
  }

  return (
    <div className="simplify-status" aria-live="polite">
      {counts.error > 0 && (
        <p className="hint">
          {t.article.failed(counts.error)}{' '}
          <button type="button" className="link-button" onClick={retryFailed}>
            {t.article.tryAgain}
          </button>
        </p>
      )}
      {counts.link && <ErrorHelpLink link={counts.link} />}
      {counts.pending > 0 && engine.kind === 'loading' && (
        <p className="hint">{t.article.loadingModel(Math.round(engine.progress * 100))}</p>
      )}
      {counts.pending > 0 && engine.kind === 'preparing' && (
        <p className="hint">{t.article.preparingModel}</p>
      )}
    </div>
  );
}

export function SimplifiedParagraph({
  original,
  state,
  lang,
  originalLang,
  originalShown,
  helpLanguage,
  phraseHelp,
  onToggleOriginal,
  onRetry,
  onStartNow,
}: {
  original: string;
  state: ParagraphState;
  lang: string;
  originalLang: string;
  originalShown: boolean;
  helpLanguage: HelpLanguage;
  phraseHelp: PhraseHelp;
  onToggleOriginal: () => void;
  onRetry: () => void;
  /** The reader asked for this paragraph: simplify it before the others. */
  onStartNow: () => void;
}) {
  const t = useUiText();
  const originalId = useId();
  // While the reader has phrase help open on the original, the simplified
  // text (or an error) waits: replacing the original would close the card.
  const [helpOpen, setHelpOpen] = useState(false);
  const pending = state.status === 'waiting' || state.status === 'working';
  if (pending || helpOpen) {
    // The original is readable at once; the simplified paragraph replaces it
    // when it is ready. A click on a waiting paragraph (also on a word, which
    // opens phrase help first) simplifies it before the others.
    return (
      <div
        className="pending-paragraph"
        aria-busy={pending}
        onClick={state.status === 'waiting' ? onStartNow : undefined}
      >
        <ReadableText
          text={original}
          lang={originalLang}
          helpLanguage={helpLanguage}
          phraseHelp={phraseHelp}
          onHelpOpenChange={setHelpOpen}
          actions={
            state.status === 'working' ? (
              <span className="pending-label working">{t.paragraph.simplifyingOriginal}</span>
            ) : state.status === 'waiting' ? (
              <span className="pending-label">
                {t.paragraph.waiting}{' '}
                <button type="button" className="link-button" onClick={onStartNow}>
                  {t.paragraph.simplifyNow}
                </button>
              </span>
            ) : (
              <span className="pending-label" role="status">
                {state.status === 'done' ? t.paragraph.readyOriginal : t.paragraph.failedOriginal}{' '}
                <button type="button" className="link-button" onClick={() => setHelpOpen(false)}>
                  {state.status === 'done' ? t.paragraph.showIt : t.paragraph.showWhy}
                </button>
              </span>
            )
          }
        />
      </div>
    );
  }
  switch (state.status) {
    case 'done': {
      return (
        <div className="simplified">
          <ReadableText
            text={state.text}
            lang={lang}
            helpLanguage={helpLanguage}
            phraseHelp={phraseHelp}
            actions={
              <>
                <button
                  type="button"
                  className="link-button original-toggle"
                  aria-expanded={originalShown}
                  aria-controls={originalId}
                  onClick={onToggleOriginal}
                >
                  {originalShown ? t.paragraph.hideOriginal : t.paragraph.original}
                </button>
                {/* The original, not the simplified text: a translation of the real source. */}
                <GoogleTranslateLink text={original} from={originalLang} to={helpLanguage}>
                  {t.paragraph.translateOriginal}
                </GoogleTranslateLink>
              </>
            }
          />
          <div id={originalId} className="original-block" hidden={!originalShown}>
            <p className="original-label">{t.paragraph.originalFromPage}</p>
            {originalShown && (
              <ReadableText
                text={original}
                lang={originalLang}
                helpLanguage={helpLanguage}
                phraseHelp={phraseHelp}
                className="original-text"
              />
            )}
          </div>
        </div>
      );
    }
    case 'error':
      return (
        <div className="paragraph-error">
          {state.link === 'usage' || state.sayOnce ? (
            // The plan's limit, or a closed Ollama, stops every paragraph at once: one notice above them all says it.
            <p className="original-label">{t.paragraph.original}</p>
          ) : (
            <div className="notice error-notice">
              <p>{state.message}</p>
              <button type="button" className="button secondary" onClick={onRetry}>
                {t.paragraph.retry}
              </button>
            </div>
          )}
          <p className="article-paragraph original-text" lang={originalLang}>
            {original}
          </p>
        </div>
      );
  }
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}
