import { useEffect, useState, useSyncExternalStore } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { formatUsd } from '@/lib/budget/format';
import { ACTION_CLICKED, type ActionClickedMessage } from '@/lib/extract/messages';
import { choosePageLanguage } from '@/lib/extract/page-language';
import { isRestrictedUrl } from '@/lib/extract/read-page';
import type { EngineStatus } from '@/lib/local/engine';
import { getLocalModel } from '@/lib/local/models';
import { watchedModel } from '@/lib/local/panel-model';
import { ERROR_LINKS, describeProviderError } from '@/lib/providers/errors';
import { checkOllama } from '@/lib/providers/ollama';
import { hasOllamaAccess } from '@/lib/providers/ollama-access';
import { pageCardsOn, siteOf, startPageCards, stopPageCards } from '@/lib/page-cards/background-cards';
import { LOCAL_READ, LOCAL_WARM, type LocalReadMessage } from '@/lib/page-cards/protocol';
import { openTabPanel } from '@/lib/panel-tab';
import { allowCloudSite, cloudSiteLabel } from '@/lib/settings/cloud-sites';
import { LEVELS, runsOnDevice, usesBuiltInModel, type PageLanguage, type Settings } from '@/lib/settings/schema';
import { rememberSiteLanguage, siteLanguage } from '@/lib/settings/site-languages';
import { updateSettings } from '@/lib/settings/storage';
import { useCloudSites } from '../sidepanel/hooks/useCloudSites';
import { useSettings } from '../sidepanel/hooks/useSettings';
import { useSpend } from '../sidepanel/hooks/useSpend';
import { useTheme } from '../sidepanel/hooks/useTheme';
import { UiTextProvider, useUiText } from '../sidepanel/ui-text';

type Tab = Browser.tabs.Tab;

/**
 * The small window of the toolbar button, once a model is set up (see
 * src/entrypoints/background.ts). Opening it gives access to the tab, like a
 * click that opens the side panel. It only starts things: it closes as soon as
 * the reader clicks the page, so the work is done by the background script
 * (src/lib/page-cards/background-cards.ts) or by the side panel.
 */
export function Launcher() {
  const state = useSettings();
  useTheme(state.status === 'ready' ? state.settings.theme : 'auto');
  if (state.status !== 'ready') return null;
  // The window's own words follow "Explain words in", as in the side panel.
  return (
    <UiTextProvider language={state.settings.helpLanguage}>
      <LauncherBody settings={state.settings} />
    </UiTextProvider>
  );
}

function LauncherBody({ settings }: { settings: Settings }) {
  const t = useUiText();
  const sites = useCloudSites(settings.provider);
  const [tab, setTab] = useState<Tab | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const local = runsOnDevice(settings);
  const builtIn = usesBuiltInModel(settings);
  /** The page's language: its level is the one shown. */
  const [language, setLanguage] = useState<PageLanguage | null>(null);

  // A local model starts loading now, while the reader looks at this window (a few seconds).
  useEffect(() => {
    if (local) void browser.runtime.sendMessage({ type: LOCAL_WARM }).catch(() => {});
  }, [local]);

  useEffect(() => {
    // Once, when the window opens, with the reading languages of that moment.
    void browser.tabs.query({ active: true, currentWindow: true }).then(async ([active]) => {
      setTab(active ?? null);
      setLanguage(await pageLanguage(active, settings.readingLanguages));
      setOn(active?.id !== undefined ? (await pageCardsOn(active.id, active.url)) !== null : false);
    });
  }, []);

  if (sites === null || on === null || language === null) return null;
  const url = tab?.url;
  const site = siteOf(url);
  const tabId = tab?.id;
  const readable = tabId !== undefined && url !== undefined && site !== null && !isRestrictedUrl(url);

  /** Must run straight from the click: Chrome opens the side panel only then. */
  function openPanel() {
    if (tabId === undefined) return;
    const opening = openTabPanel(tabId);
    // A panel that is open already may show the page before this one: it can read this one now.
    const message: ActionClickedMessage = { type: ACTION_CLICKED, tabId };
    void browser.runtime.sendMessage(message).catch(() => {});
    // The panel shows its own help on the page.
    const stopping = on ? stopPageCards(tabId) : Promise.resolve();
    void Promise.allSettled([opening, stopping]).then(() => window.close());
  }

  async function start(allowFirst: boolean) {
    if (tabId === undefined || !url || !site) return;
    setBusy(true);
    setError(null);
    try {
      if (allowFirst) await allowCloudSite(settings.provider, site);
      await startPageCards(tabId, url, language ?? undefined);
      if (local) {
        // The background script reads the article and works through it.
        const read: LocalReadMessage = { type: LOCAL_READ, tabId };
        await browser.runtime.sendMessage(read);
      }
      window.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  }

  async function stop() {
    if (tabId === undefined) return;
    await stopPageCards(tabId);
    window.close();
  }

  let body;
  if (!readable || site === null) {
    body = <p className="hint">{t.launcher.cannotRead}</p>;
  } else if (on) {
    body = (
      <>
        <p className="hint">{t.launcher.clickHint}</p>
        <button type="button" className="button secondary" onClick={() => void stop()}>
          {t.launcher.stop}
        </button>
      </>
    );
  } else if (local || sites.includes(site)) {
    // The local model needs no consent: the text stays on this computer.
    body = (
      <>
        <p className="site">{cloudSiteLabel(site)}</p>
        <button type="button" className="button" disabled={busy} onClick={() => void start(false)}>
          {t.launcher.read}
        </button>
        <p className="hint">{local ? t.launcher.readHintLocal : t.launcher.readHint}</p>
      </>
    );
  } else {
    body = (
      <div className="notice cloud-consent" role="region" aria-label={t.consent.region}>
        <p>
          {settings.provider === 'chatgpt' ? (
            t.chatgpt.consentClicked(cloudSiteLabel(site))
          ) : (
            <>
              {t.launcher.consent(cloudSiteLabel(site))}
              <strong>{settings.model}</strong>.
            </>
          )}
        </p>
        <button type="button" className="button" disabled={busy} onClick={() => void start(true)}>
          {t.launcher.allowAndRead}
        </button>
        <p className="hint">{t.launcher.consentHint(cloudSiteLabel(site))}</p>
      </div>
    );
  }

  return (
    <main className="launcher">
      {/* The name and the level in one row: the window stays short. */}
      <div className="launcher-top">
        <h1>ReadDial</h1>
        <LevelButtons settings={settings} language={language} />
      </div>
      {body}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {builtIn && <ModelProblem />}
      {settings.provider === 'ollama' && <OllamaProblem model={settings.ollamaModel} />}
      <Footer settings={settings} onOpenPanel={openPanel} />
    </main>
  );
}

/**
 * The page's language, to show the level in it: remembered for an allowed site
 * (a site is nearly always in one language), else read from the page's words,
 * which takes a moment. With one reading language there is nothing to find.
 */
async function pageLanguage(tab: Tab | undefined, reading: Settings['readingLanguages']): Promise<PageLanguage> {
  const first = reading[0] ?? 'nl';
  const site = siteOf(tab?.url);
  if (reading.length < 2 || tab?.id === undefined || !tab.url || !site || isRestrictedUrl(tab.url)) return first;
  const known = await siteLanguage(site).catch(() => null);
  if (known) return known;
  try {
    const [injection] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      // The article, when the page marks it, without menus; a few thousand characters are plenty.
      func: () => ({
        lang: document.documentElement.lang || '',
        text: (document.querySelector('article') ?? document.querySelector('main') ?? document.body)?.innerText.slice(0, 6000) ?? '',
      }),
    });
    const page = injection?.result as { lang: string; text: string } | undefined;
    if (!page) return first;
    const choice = choosePageLanguage(page.text, page.lang, reading);
    if (choice.sure && choice.other === null) void rememberSiteLanguage(site, choice.language).catch(() => {});
    return choice.language;
  } catch {
    return first; // ReadDial may not read this tab.
  }
}

/** The level in the page's language; with two reading languages, the language is named. */
function LevelButtons({ settings, language }: { settings: Settings; language: PageLanguage }) {
  const t = useUiText();
  const name = t.languages[language];
  const buttons = (
    <div className="segmented" role="radiogroup" aria-label={t.app.levelIn(name)}>
      {LEVELS.map((level) => (
        <label key={level} className="segment">
          <input
            type="radio"
            name="level"
            value={level}
            checked={settings.levels[language] === level}
            onChange={() => void updateSettings((current) => ({ levels: { ...current.levels, [language]: level } }))}
          />
          <span>{level}</span>
        </label>
      ))}
    </div>
  );
  if (settings.readingLanguages.length < 2) return buttons;
  return (
    <div className="launcher-level">
      <span className="launcher-language">{name}</span>
      {buttons}
    </div>
  );
}

/** What the local model in the hidden page is doing; it started loading when this window opened. */
function useModelStatus(): EngineStatus {
  return useSyncExternalStore(watchedModel.subscribe, watchedModel.getStatus);
}

/** "Getting the model ready…", then "Model ready". A failure is said above, with its reason. */
function ModelState() {
  const t = useUiText();
  const status = useModelStatus();
  if (status.kind === 'error') return null;
  return (
    <p className="hint" aria-live="polite">
      {status.kind === 'ready' ? t.launcher.modelReady : t.launcher.modelPreparing}
    </p>
  );
}

/** Why the local model could not load: before, the window said nothing and the first click failed. */
function ModelProblem() {
  const status = useModelStatus();
  if (status.kind !== 'error') return null;
  return (
    <p className="error" role="alert">
      {describeProviderError(status.error)}
    </p>
  );
}

/** Why Ollama would not answer, before the first click on the page fails. */
function OllamaProblem({ model }: { model: string }) {
  const t = useUiText();
  const [problem, setProblem] = useState<'ollama-off' | 'ollama-blocked' | 'ollama-model' | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const state = (await hasOllamaAccess()) ? await checkOllama() : { kind: 'blocked' as const };
      if (!active) return;
      if (state.kind === 'connected') setProblem(state.models.some(({ name }) => name === model) ? null : 'ollama-model');
      else setProblem(state.kind === 'blocked' ? 'ollama-blocked' : 'ollama-off');
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [model]);
  if (problem === null) return null;
  return (
    <p className="error" role="alert">
      {t.errors[problem]}
    </p>
  );
}

/** The side panel, as a link: the one big button is for this page. And what was spent this month. */
function Footer({ settings, onOpenPanel }: { settings: Settings; onOpenPanel: () => void }) {
  const t = useUiText();
  const spend = useSpend();
  if (usesBuiltInModel(settings)) {
    return (
      <div className="launcher-footer">
        <button type="button" className="link-button" onClick={onOpenPanel}>
          {t.launcher.openPanel}
        </button>
        <div className="launcher-spend">
          <p className="hint">{t.launcher.local(getLocalModel(settings.localModel).label)}</p>
          <ModelState />
        </div>
      </div>
    );
  }
  if (settings.provider === 'ollama') {
    return (
      <div className="launcher-footer">
        <button type="button" className="link-button" onClick={onOpenPanel}>
          {t.launcher.openPanel}
        </button>
        <p className="hint">Ollama · {settings.ollamaModel}</p>
      </div>
    );
  }
  if (settings.provider === 'chatgpt') {
    const { url, label } = ERROR_LINKS.usage;
    return (
      <div className="launcher-footer">
        <button type="button" className="link-button" onClick={onOpenPanel}>
          {t.launcher.openPanel}
        </button>
        <p className="hint launcher-plan">
          {t.chatgpt.plan}
          <a href={url} target="_blank" rel="noreferrer">
            {label(t)} ↗
          </a>
        </p>
      </div>
    );
  }
  const budget = settings.limits.monthlyBudgetUsd;
  const share = spend && budget > 0 ? Math.min(1, spend.costUsd / budget) : spend ? 1 : 0;
  return (
    <div className="launcher-footer">
      <button type="button" className="link-button" onClick={onOpenPanel}>
        {t.launcher.openPanel}
      </button>
      <div className="launcher-spend">
        <p className="hint">
          {t.launcher.cloud}
          {spend ? t.launcher.spent(formatUsd(spend.costUsd), formatUsd(budget)) : ''}
        </p>
        {spend && (
          <div
            className="meter"
            role="meter"
            aria-label={t.launcher.meter}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
          >
            <div className="meter-fill" style={{ width: `${share * 100}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
