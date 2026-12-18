import { useEffect, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { formatUsd } from '@/lib/budget/format';
import { isRestrictedUrl } from '@/lib/extract/read-page';
import { getLocalModel } from '@/lib/local/models';
import { pageCardsOn, siteOf, startPageCards, stopPageCards } from '@/lib/page-cards/background-cards';
import { LOCAL_READ, LOCAL_WARM, type LocalReadMessage } from '@/lib/page-cards/protocol';
import { allowCloudSite, cloudSiteLabel } from '@/lib/settings/cloud-sites';
import { LEVELS, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { useCloudSites } from '../sidepanel/hooks/useCloudSites';
import { useSettings } from '../sidepanel/hooks/useSettings';
import { useSpend } from '../sidepanel/hooks/useSpend';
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
  const sites = useCloudSites();
  const [tab, setTab] = useState<Tab | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const local = settings.provider === 'webllm';

  // A local model starts loading now, while the reader looks at this window (a few seconds).
  useEffect(() => {
    if (local) void browser.runtime.sendMessage({ type: LOCAL_WARM }).catch(() => {});
  }, [local]);

  useEffect(() => {
    void browser.tabs.query({ active: true, currentWindow: true }).then(async ([active]) => {
      setTab(active ?? null);
      setOn(active?.id !== undefined ? (await pageCardsOn(active.id, active.url)) !== null : false);
    });
  }, []);

  if (sites === null || on === null) return null;
  const url = tab?.url;
  const site = siteOf(url);
  const tabId = tab?.id;
  const readable = tabId !== undefined && url !== undefined && site !== null && !isRestrictedUrl(url);

  /** Must run straight from the click: Chrome opens the side panel only then. */
  function openPanel() {
    if (tab?.windowId === undefined) return;
    const opening = browser.sidePanel.open({ windowId: tab.windowId });
    // The panel shows its own help on the page.
    const stopping = on && tabId !== undefined ? stopPageCards(tabId) : Promise.resolve();
    void Promise.allSettled([opening, stopping]).then(() => window.close());
  }

  async function start(allowFirst: boolean) {
    if (tabId === undefined || !url || !site) return;
    setBusy(true);
    setError(null);
    try {
      if (allowFirst) await allowCloudSite(site);
      await startPageCards(tabId, url);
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
          {t.launcher.consent(cloudSiteLabel(site))}
          <strong>{settings.model}</strong>.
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
        <LevelButtons settings={settings} />
      </div>
      {body}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Footer settings={settings} onOpenPanel={openPanel} />
    </main>
  );
}

function LevelButtons({ settings }: { settings: Settings }) {
  const t = useUiText();
  return (
    <div className="segmented" role="radiogroup" aria-label={t.app.level}>
      {LEVELS.map((level) => (
        <label key={level} className="segment">
          <input
            type="radio"
            name="level"
            value={level}
            checked={settings.level === level}
            onChange={() => void updateSettings({ level })}
          />
          <span>{level}</span>
        </label>
      ))}
    </div>
  );
}

/** The side panel, as a link: the one big button is for this page. And what was spent this month. */
function Footer({ settings, onOpenPanel }: { settings: Settings; onOpenPanel: () => void }) {
  const t = useUiText();
  const spend = useSpend();
  if (settings.provider === 'webllm') {
    return (
      <div className="launcher-footer">
        <button type="button" className="link-button" onClick={onOpenPanel}>
          {t.launcher.openPanel}
        </button>
        <div className="launcher-spend">
          <p className="hint">{t.launcher.local(getLocalModel(settings.localModel).label)}</p>
        </div>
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
