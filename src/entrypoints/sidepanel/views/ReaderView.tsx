import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { browser } from 'wxt/browser';
import { afterLoad, rememberArticle } from '@/lib/extract/auto-read';
import { languageName, otherLanguage, type GuessedLanguage } from '@/lib/extract/language';
import { isActionClickedMessage } from '@/lib/extract/messages';
import { countParagraphs, splitPastedText } from '@/lib/extract/paragraphs';
import { readActivePage } from '@/lib/extract/read-page';
import { hasSiteAccess, removeSiteAccess, requestSiteAccess, siteMatchPattern } from '@/lib/extract/site-access';
import type { LocalModelId } from '@/lib/local/models';
import type { Article, ReadPageError } from '@/lib/extract/types';
import { TARGET_LANGUAGES, type HelpLanguage, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { allowCloudSite, cloudPermission, cloudSiteLabel, type CloudPermission } from '@/lib/settings/cloud-sites';
import type { ParagraphState } from '@/lib/simplify/queue';
import { GoogleTranslateLink } from '../components/GoogleTranslateLink';
import { ReadableText } from '../components/ReadableText';
import { SetupChoice } from '../components/SetupChoice';
import { SlowNotice } from '../components/SlowNotice';
import { SmallerModelOffer } from '../components/SmallerModelOffer';
import { ElsewhereNotice } from '../components/ElsewhereNotice';
import { useCloudSites } from '../hooks/useCloudSites';
import { useEngineStatus } from '../hooks/useLocalModel';
import { useOriginals, type Originals } from '../hooks/useOriginals';
import { usePageCards, type PageCards } from '../hooks/usePageCards';
import { usePhraseHelp, type PhraseHelp } from '../hooks/usePhraseHelp';
import { useSimplification, type Simplification } from '../hooks/useSimplification';

interface ReaderViewProps {
  settings: Settings;
  apiKey: string;
  localModels: LocalModelId[];
  setupComplete: boolean;
  onOpenSettings: () => void;
}

type ReaderState =
  | { status: 'idle' }
  | { status: 'reading' }
  /** A home or section page, found while reading by itself: nothing is simplified. */
  | { status: 'list' }
  | { status: 'error'; error: ReadPageError; detail?: string; page?: Article }
  | { status: 'ready'; article: Article };

/** Wait after a page loaded, before it is read by itself. */
const AFTER_LOAD_MS = 700;

const ERROR_MESSAGES: Record<ReadPageError, string> = {
  restricted:
    'Chrome does not let extensions read this page (browser pages, the Web Store and similar). Open an article on a normal website, or paste the text.',
  'no-access':
    'ReadDial may only read a page right after you click its button in the toolbar. Click the ReadDial button now and the page is read at once. Or paste the text.',
  'no-article': 'No article text was found on this page. You can paste the text instead.',
  failed: 'Something went wrong while reading this page. You can paste the text instead.',
};

export function ReaderView({ settings, apiKey, localModels, setupComplete, onOpenSettings }: ReaderViewProps) {
  const [state, setState] = useState<ReaderState>({ status: 'idle' });
  const article = state.status === 'ready' ? state.article : null;
  // In cloud mode nothing from a site is sent before the reader allowed that
  // site once. Pasted text is sent when the note next to the paste box said so,
  // and otherwise asked about: a provider change, here or in another window,
  // must not send what was pasted to stay on this computer. A page without a
  // web address is never sent.
  const cloudSites = useCloudSites();
  const cloud = settings.provider === 'openrouter';
  const [pasteAllowed, setPasteAllowed] = useState<Article | null>(null);
  const permission: CloudPermission | null =
    cloud && article ? cloudPermission(article, cloudSites, pasteAllowed === article) : null;
  // A page that is clearly in another language is shown as it is, until the reader asks for it anyway.
  const textLanguage = useMemo(
    () => (article ? otherLanguage(articleText(article), settings.targetLanguage) : null),
    [article, settings.targetLanguage],
  );
  const [anyway, setAnyway] = useState<Article | null>(null);
  const wrongLanguage = textLanguage !== null && anyway !== article ? textLanguage : null;
  const cloudAllowed = !cloud || permission === 'allowed';
  const askCloud = setupComplete && !wrongLanguage && typeof permission === 'object' ? (permission?.ask ?? null) : null;
  const cloudBlocked = setupComplete && !wrongLanguage && permission === 'never';
  const simplification = useSimplification(article, settings, apiKey, setupComplete && cloudAllowed && !wrongLanguage, article !== null && anyway === article);
  const originals = useOriginals(article);
  const phraseHelp = usePhraseHelp(simplification.provider, settings, article, apiKey);
  const pageCards = usePageCards(
    article,
    simplification,
    settings,
    phraseHelp,
    !setupComplete
      ? 'Finish setting up ReadDial in its side panel first.'
      : wrongLanguage
        ? `This page looks like ${languageName(wrongLanguage)}; ReadDial simplifies Dutch.`
        : askCloud?.kind === 'site'
        ? `Allow ${cloudSiteLabel(askCloud.site)} in the ReadDial side panel to have its paragraphs simplified.`
        : cloudBlocked
          ? 'ReadDial does not send this text to the cloud: it could not tell which website it comes from.'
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
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const pasteId = useId();

  // The panel reads by itself: when it opens (a click on the toolbar button
  // opened it, and gave access to the tab), on another click on that button,
  // and when the reader goes to another article in the tab they are reading.
  // That last one works as long as Chrome gives access: on the same site, or
  // on sites with "Always allow".
  const restartCards = () => {
    // Also called while the cards work: frames in the page (ads) finish loading too.
    if (pageHelp && pageCards.status.kind !== 'on' && pageCards.status.kind !== 'starting') startPageCards();
  };
  const latest = useRef({ state, article, restartCards });
  latest.current = { state, article, restartCards };
  useEffect(() => {
    const activeTab = async () => (await browser.tabs.query({ active: true, currentWindow: true }))[0];

    void handleReadPage('opened');

    const onMessage = (message: unknown) => {
      if (!isActionClickedMessage(message)) return;
      // The message reaches the panels of all windows; only the one showing
      // the clicked tab reads it.
      void activeTab().then((tab) => {
        const now = latest.current;
        if (tab?.id !== message.tabId || now.state.status === 'reading') return;
        // This page is shown already: a new read would only simplify it all again.
        if (now.article && afterLoad(now.article, tab) === 'restart-cards') {
          now.restartCards();
        } else void handleReadPage('clicked');
      });
    };

    const timers = new Map<number, ReturnType<typeof setTimeout>>();
    const onUpdated = (tabId: number, change: { status?: string }) => {
      if (change.status !== 'complete') return;
      clearTimeout(timers.get(tabId));
      // Some sites change the address first and the text a moment later.
      const timer = setTimeout(() => {
        timers.delete(tabId);
        void activeTab().then((tab) => {
          const now = latest.current;
          if (!tab || tab.id !== tabId || now.state.status === 'reading') return;
          const next = afterLoad(now.article, tab);
          if (next === 'read') void handleReadPage('moved');
          else if (next === 'restart-cards') now.restartCards();
        });
      }, AFTER_LOAD_MS);
      timers.set(tabId, timer);
    };

    browser.runtime.onMessage.addListener(onMessage);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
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
      const result = await readActivePage();
      if (request !== latestRef.current) return;
      if (result.ok && (!result.list || why === 'asked')) {
        setState({ status: 'ready', article: rememberArticle(recentRef.current, result.article) });
        setPasteOpen(false);
      } else if (result.ok) {
        if (why !== 'moved' || before.status !== 'ready') setState({ status: 'list' });
      } else if (why === 'moved') {
        return;
      } else if (why === 'opened' && result.error !== 'no-article') {
        setState({ status: 'idle' });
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
        title: 'Pasted text',
        url: null,
        siteName: null,
        lang: '',
        blocks,
        // Only when the note with the cloud as destination was on screen.
        pastedForCloud: setupComplete && settings.provider === 'openrouter',
      },
    });
    setPasteOpen(false);
  }

  return (
    <section className="view reader">
      {!setupComplete && (
        <SetupChoice settings={settings} localModels={localModels} onOpenSettings={onOpenSettings} />
      )}

      {setupComplete && <SlowNotice settings={settings} onOpenSettings={onOpenSettings} />}
      {setupComplete && <SmallerModelOffer settings={settings} />}
      {setupComplete && settings.provider === 'webllm' && <ElsewhereNotice model={settings.localModel} />}

      {/* Pasting has a screen of its own, so the box does not push the article down. */}
      {pasteOpen && (
        <div className="paste" role="region" aria-labelledby={`${pasteId}-title`}>
          <div className="paste-head">
            <button type="button" className="link-button" onClick={() => setPasteOpen(false)}>
              ← Back
            </button>
            <h2 className="paste-title" id={`${pasteId}-title`}>
              Paste text
            </h2>
          </div>
          {setupComplete && <p className="hint paste-destination">{pasteDestination(settings)}</p>}
          <label className="visually-hidden" htmlFor={`${pasteId}-text`}>
            The text you want to read
          </label>
          <textarea
            id={`${pasteId}-text`}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={14}
            placeholder="Leave an empty line between paragraphs."
            autoFocus
          />
          <button
            type="button"
            className="button"
            onClick={handleUsePastedText}
            disabled={pasteText.trim() === ''}
          >
            Show text
          </button>
        </div>
      )}

      {!pasteOpen && state.status === 'error' && (
        <div className="notice error-notice" role="alert">
          <p>{ERROR_MESSAGES[state.error]}</p>
          {state.detail && <p className="hint">Details: {state.detail}</p>}
          {state.page?.url && (
            <button type="button" className="button secondary" onClick={() => handlePickOnPage(state.page as Article)}>
              Choose text on the page
            </button>
          )}
        </div>
      )}

      {!pasteOpen && state.status === 'reading' && <p className="placeholder">Reading…</p>}

      {!pasteOpen && state.status === 'idle' && (
        <p className="placeholder">
          Open an article, then click the ReadDial button in the toolbar. Its main text appears here, without menus or
          ads.
        </p>
      )}

      {!pasteOpen && state.status === 'list' && (
        <p className="placeholder" role="status">
          This looks like a list of articles. Open one of them in this tab and ReadDial reads it by itself. To read the
          list, click “Read this page”.
        </p>
      )}

      {/* With an article shown, these two are in its "More" menu. */}
      {!pasteOpen && (state.status === 'idle' || state.status === 'list' || state.status === 'error') && (
        <div className="reader-actions">
          <button type="button" className="button" onClick={() => void handleReadPage('asked')}>
            Read this page
          </button>
          <button type="button" className="button secondary" onClick={() => setPasteOpen(true)}>
            Paste text
          </button>
        </div>
      )}

      {!pasteOpen && state.status === 'ready' && (
        <ArticleView
          article={state.article}
          settings={settings}
          simplification={simplification}
          originals={originals}
          phraseHelp={phraseHelp}
          pageCards={pageCards}
          setupComplete={setupComplete}
          askCloud={askCloud}
          cloudBlocked={cloudBlocked}
          textLanguage={textLanguage}
          wrongLanguage={wrongLanguage}
          onSimplifyAnyway={() => setAnyway(state.article)}
          onAllowPaste={() => setPasteAllowed(state.article)}
          onReadPage={() => void handleReadPage('asked')}
          onPaste={() => setPasteOpen(true)}
        />
      )}
    </section>
  );
}

/** The article's paragraphs as one text, to tell its language. */
function articleText(article: Article): string {
  return article.blocks
    .filter((block) => block.kind === 'paragraph')
    .map((block) => block.text)
    .join('\n');
}

/** Said next to the paste box, so nobody pastes private text without knowing where it goes. */
function pasteDestination(settings: Settings): string {
  if (settings.provider === 'webllm') return 'Text you paste stays on this computer: the local model simplifies it.';
  return `Text you paste is sent to OpenRouter, which passes it to the model ${settings.model}, to simplify it and to explain phrases.`;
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
  onSimplifyAnyway,
  onAllowPaste,
  onReadPage,
  onPaste,
  setupComplete,
}: {
  article: Article;
  setupComplete: boolean;
  settings: Settings;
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
  onSimplifyAnyway: () => void;
  onAllowPaste: () => void;
  onReadPage: () => void;
  onPaste: () => void;
}) {
  const paragraphs = countParagraphs(article.blocks);
  const limit = settings.limits.maxParagraphsPerPage;
  const host = article.url ? safeHost(article.url) : null;
  const target = TARGET_LANGUAGES.find((lang) => lang.code === settings.targetLanguage);
  const pageLang = article.lang.toLowerCase();
  // The page's own label, when the words themselves do not tell.
  const labelledOther = textLanguage === null && pageLang !== '' && !pageLang.startsWith(settings.targetLanguage);
  const { states, indices, provider } = simplification;
  // The language of the page text, so screen readers pronounce it right.
  const originalLang = textLanguage ?? (article.lang || settings.targetLanguage);
  const bodyRef = useRef<HTMLDivElement>(null);
  useOnScreen(bodyRef, article, simplification.prioritize);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  const counts = countStates(simplification);
  const pageHelpShown = pageCards.available && setupComplete && !wrongLanguage;

  // One line instead of many: the details are one click away, behind "ⓘ".
  const progress =
    provider && indices.length > 0
      ? counts.pending > 0
        ? `${counts.done}/${indices.length} simplifying…`
        : `${counts.done}/${indices.length} simplified`
      : paragraphs > 0
        ? `${paragraphs} paragraph${paragraphs === 1 ? '' : 's'}`
        : null;
  const where = provider ? (provider.sendsTextOffDevice ? 'in the cloud' : 'on this computer') : 'Details';

  const menuItems: MenuItem[] = [
    { label: article.source === 'page' ? 'Read the page again' : 'Read this page', onSelect: onReadPage },
    { label: 'Paste text', onSelect: onPaste },
  ];
  if (pageHelpShown) {
    const on = pageCards.status.kind === 'on';
    menuItems.push({
      label: on ? 'Turn off help on the page' : 'Turn on help on the page',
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
            {provider && indices.length > 0 && (
              <button
                type="button"
                className="tool-button"
                aria-pressed={originals.showAll}
                onClick={() => originals.setShowAll(!originals.showAll)}
              >
                Originals
              </button>
            )}
            <MoreMenu items={menuItems} />
          </div>
        </div>
        <div className="info-box" id={infoId} hidden={!infoOpen}>
          {provider && !provider.sendsTextOffDevice && (
            <p>Simplified by {provider.label} on your computer. It was not sent anywhere for that.</p>
          )}
          {provider?.sendsTextOffDevice && (
            <p>
              Sent to {provider.label} ({settings.model}) from this page so far:{' '}
              {simplification.sent.characters.toLocaleString('en')} characters in {simplification.sent.requests} request
              {simplification.sent.requests === 1 ? '' : 's'}.
            </p>
          )}
          {!provider && <p>Nothing on this page is simplified yet, so nothing was sent anywhere.</p>}
          {phraseHelp.available && (
            <p>
              Click a word to see what it means in this sentence.
              {phraseHelp.sentences && ' Chrome translates the sentence on this computer.'}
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
          <p className="hint">
            This page says its language is “{article.lang}”, not {target?.label ?? settings.targetLanguage}.
          </p>
        )}
        {wrongLanguage && (
          <div className="notice" role="status">
            <p>
              This text looks like {languageName(wrongLanguage)}, not {target?.label ?? settings.targetLanguage}. ReadDial
              makes {target?.label ?? settings.targetLanguage} text easier to read, so it shows this one as it is.
            </p>
            <button type="button" className="button secondary" onClick={onSimplifyAnyway}>
              Simplify anyway
            </button>
          </div>
        )}
        {provider && paragraphs > limit && (
          <p className="hint">Long page: only the first {limit} paragraphs are simplified.</p>
        )}
        {article.tables !== undefined && article.tables > 0 && (
          <p className="hint">
            {article.tables === 1 ? 'This page has a table' : `This page has ${article.tables} tables`} that ReadDial does
            not show here. Read {article.tables === 1 ? 'it' : 'them'} on the page
            {pageCards.status.kind === 'on' ? '; click a cell there to see it simplified.' : '.'}
          </p>
        )}
        {article.source === 'page' && article.url && <SiteAccess url={article.url} />}
        {askCloud?.kind === 'site' && (
          <CloudConsent site={askCloud.site} settings={settings} paragraphs={Math.min(paragraphs, limit)} />
        )}
        {askCloud?.kind === 'paste' && <PasteConsent settings={settings} onAllow={onAllowPaste} />}
        {cloudBlocked && (
          <div className="notice" role="status">
            <p>
              ReadDial could not tell which website this text comes from, so it does not send it to the cloud. You
              read the original. To have it simplified, copy the text and paste it.
            </p>
          </div>
        )}
        {provider && paragraphs > 0 && <SimplifyProblems simplification={simplification} counts={counts} />}
        {!settings.readerTipSeen && (phraseHelp.available || pageCards.status.kind === 'on') && (
          <FirstUseTip words={phraseHelp.available} page={pageCards.status.kind === 'on'} />
        )}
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
                  lang={settings.targetLanguage}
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
  const { status } = pageCards;
  if (status.kind === 'starting') return <p>Adding help to the page…</p>;
  if (status.kind !== 'on') return <p>Help on the page is off. Turn it on in the ⋯ menu.</p>;
  return (
    <p>
      {status.total === 0
        ? 'Click a text on the page to see it simplified there.'
        : status.found === 0
          ? 'ReadDial found none of these paragraphs on the page itself, but you can click any other text there.'
          : `Click a paragraph on the page to see it simplified there (${status.found} of ${status.total} found). Other text works too, such as the title.`}
    </p>
  );
}

/** How to get help, shown until the reader closes it; the same is in the "ⓘ" details. */
function FirstUseTip({ words, page }: { words: boolean; page: boolean }) {
  return (
    <div className="tip" role="note">
      <div>
        {words && <p>Click a word to see what it means in this sentence.</p>}
        {page && <p>Click a paragraph on the page to see it simplified right under it.</p>}
      </div>
      <button type="button" className="link-button" onClick={() => void updateSettings({ readerTipSeen: true })}>
        Got it
      </button>
    </div>
  );
}

interface MenuItem {
  label: string;
  onSelect: () => void;
}

/** The article's less used actions, behind one small button. */
function MoreMenu({ items }: { items: MenuItem[] }) {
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
        aria-label="More"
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
  const label = cloudSiteLabel(site);
  return (
    <div className="notice cloud-consent" role="region" aria-label="Send text to the cloud">
      <p>
        Paragraphs from {label} will be sent to OpenRouter, which passes them to the model <strong>{settings.model}</strong>. This page:{' '}
        {paragraphs > 0 ? `up to ${paragraphs} paragraph${paragraphs === 1 ? '' : 's'}, and the texts you click.` : 'only the texts you click.'}
      </p>
      <div className="consent-actions">
        <button type="button" className="button" onClick={() => void allowCloudSite(site)}>
          Allow for {label}
        </button>
      </div>
      <p className="hint">
        ReadDial will not ask again for {label}: the next articles you open there while this panel is open can be
        sent by themselves. Settings → Privacy lists the sites you allowed. Until then you read the original text.
      </p>
    </div>
  );
}

/** Asked when pasted text was opened to stay on this computer and a cloud model was set up after that. */
function PasteConsent({ settings, onAllow }: { settings: Settings; onAllow: () => void }) {
  return (
    <div className="notice cloud-consent" role="region" aria-label="Send text to the cloud">
      <p>
        You pasted this text before a cloud model was set up, so nothing of it was sent to OpenRouter. If you send it,
        OpenRouter passes it to the model <strong>{settings.model}</strong>, to simplify it and to explain phrases.
      </p>
      <div className="consent-actions">
        <button type="button" className="button" onClick={onAllow}>
          Send this text
        </button>
      </div>
      <p className="hint">This is only for this text. Until then you read the original.</p>
    </div>
  );
}

/** Offers lasting access to this one site, so new pages there need no toolbar click. */
function SiteAccess({ url }: { url: string }) {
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
        While this panel is open, ReadDial reads and simplifies articles you open on {host} by itself.{' '}
        <button type="button" className="link-button" onClick={() => void removeSiteAccess(url).then((removed) => removed && setGranted(false))}>
          Remove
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
        Always allow on {host}
      </button>{' '}
      so articles you open there are read and simplified by themselves while this panel is open.
    </p>
  );
}

interface StateCounts {
  done: number;
  error: number;
  pending: number;
}

function countStates({ states, indices }: Simplification): StateCounts {
  const counts = { done: 0, error: 0, pending: 0 };
  for (const index of indices) {
    const status = states[index]?.status;
    if (status === 'done') counts.done++;
    else if (status === 'error') counts.error++;
    else counts.pending++;
  }
  return counts;
}

/** What the reader must see or can act on: failed paragraphs and a model that is still loading. */
function SimplifyProblems({ simplification, counts }: { simplification: Simplification; counts: StateCounts }) {
  const { retryFailed } = simplification;
  const engine = useEngineStatus();
  if (counts.error === 0 && !(counts.pending > 0 && (engine.kind === 'loading' || engine.kind === 'preparing'))) {
    return null;
  }

  return (
    <div className="simplify-status" aria-live="polite">
      {counts.error > 0 && (
        <p className="hint">
          {counts.error} paragraph{counts.error === 1 ? '' : 's'} could not be simplified.{' '}
          <button type="button" className="link-button" onClick={retryFailed}>
            Try again
          </button>
        </p>
      )}
      {counts.pending > 0 && engine.kind === 'loading' && (
        <p className="hint">Loading the local model… {Math.round(engine.progress * 100)}%</p>
      )}
      {counts.pending > 0 && engine.kind === 'preparing' && (
        <p className="hint">Preparing the local model for your graphics card. This can take a minute.</p>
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
              <span className="pending-label working">Original · simplifying…</span>
            ) : state.status === 'waiting' ? (
              <span className="pending-label">
                Original · waiting{' '}
                <button type="button" className="link-button" onClick={onStartNow}>
                  Simplify now
                </button>
              </span>
            ) : (
              <span className="pending-label" role="status">
                Original · {state.status === 'done' ? 'Simplified text ready' : 'Could not be simplified'}{' '}
                <button type="button" className="link-button" onClick={() => setHelpOpen(false)}>
                  {state.status === 'done' ? 'Show it' : 'Show why'}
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
                  {originalShown ? 'Hide original' : 'Original'}
                </button>
                {/* The original, not the simplified text: a translation of the real source. */}
                <GoogleTranslateLink text={original} from={originalLang} to={helpLanguage}>
                  Translate original with Google
                </GoogleTranslateLink>
              </>
            }
          />
          <div id={originalId} className="original-block" hidden={!originalShown}>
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
          <div className="notice error-notice">
            <p>{state.message}</p>
            <button type="button" className="button secondary" onClick={onRetry}>
              Retry
            </button>
          </div>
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
