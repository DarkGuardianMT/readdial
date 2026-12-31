import { useEffect, useState } from 'react';
import { listSiteAccess, removeSitePattern, watchSiteAccess } from '@/lib/extract/site-access';
import { LOCAL_MODELS, formatGigabytes, type LocalModelId } from '@/lib/local/models';
import { OPENAI_PRIVACY_URL } from '@/lib/providers/chatgpt-urls';
import { cloudSiteLabel, forgetCloudSite } from '@/lib/settings/cloud-sites';
import { cloudModelName, runsOnDevice, type Settings } from '@/lib/settings/schema';
import { chromeTranslatorApi } from '@/lib/translate/chrome-translator';
import { clearNotebook } from '@/lib/notebook/store';
import { useCloudSites } from '../hooks/useCloudSites';
import { useNotebook } from '../hooks/useNotebook';
import { useUiText } from '../ui-text';

interface PrivacySectionProps {
  /** The saved settings: this describes what happens now, not the unsaved form. */
  settings: Settings;
  /** An OpenRouter key is here. */
  hasKey: boolean;
  /** Connected with ChatGPT. */
  hasChatGpt: boolean;
  localModels: LocalModelId[];
}

/** Where the text goes, what is kept in this browser, and which sites are allowed. */
export function PrivacySection({ settings, hasKey, hasChatGpt, localModels }: PrivacySectionProps) {
  const t = useUiText();
  // Each cloud has its own list; the one in use is always shown, another only with sites in it.
  const siteLists = [
    { id: 'chatgpt', name: 'ChatGPT', sites: useCloudSites('chatgpt') ?? [] },
    { id: 'openrouter', name: 'OpenRouter', sites: useCloudSites('openrouter') ?? [] },
  ] as const;
  const readSites = useReadSites();
  const local = runsOnDevice(settings);
  const models = LOCAL_MODELS.filter((model) => localModels.includes(model.id));

  return (
    <fieldset>
      <legend>{t.privacy.title}</legend>

      <div className="field">
        <span className="field-label">{t.privacy.where}</span>
        {settings.provider === 'ollama' ? (
          <p className="hint">{t.ollama.privacyWhere(chromeTranslatorApi() !== null)}</p>
        ) : local ? (
          <p className="hint">{t.privacy.local(chromeTranslatorApi() !== null)}</p>
        ) : settings.provider === 'chatgpt' ? (
          <p className="hint">
            {t.chatgpt.privacyWhere}
            <a href={OPENAI_PRIVACY_URL} target="_blank" rel="noreferrer">
              {t.privacy.policy}
            </a>
            {t.chatgpt.privacyWhereEnd}
          </p>
        ) : (
          <p className="hint">
            {t.privacy.cloud(cloudModelName(settings) || t.privacy.noModel)}
            <a href="https://openrouter.ai/privacy" target="_blank" rel="noreferrer">
              {t.privacy.policy}
            </a>
            {t.privacy.policyEnd}
          </p>
        )}
        <p className="hint">{t.privacy.google}</p>
      </div>

      <div className="field">
        <span className="field-label">{t.privacy.kept}</span>
        <ul className="privacy-list">
          <li>{t.privacy.keptSettings}</li>
          {hasKey && <li>{t.privacy.keptKey}</li>}
          {hasChatGpt && <li>{t.chatgpt.privacyKept}</li>}
          <li>{t.privacy.keptSites}</li>
          <li>{t.privacy.keptNotebook}</li>
          {models.length > 0 && (
            <li>
              {t.privacy.keptModels(
                models.length,
                models.map((model) => `${model.label} (${formatGigabytes(model.downloadBytes)})`).join(', '),
              )}
            </li>
          )}
        </ul>
        <p className="hint">{t.privacy.notSaved}</p>
      </div>

      <DeleteNotebook />

      {siteLists
        .filter(({ id, sites }) => sites.length > 0 || id === (settings.provider === 'chatgpt' ? 'chatgpt' : 'openrouter'))
        .map(({ id, name, sites }) => (
          <SiteList
            key={id}
            title={t.privacy.cloudSites(name)}
            empty={t.privacy.none}
            sites={sites.map((site) => ({ id: site, label: cloudSiteLabel(site) }))}
            onRemove={(site) => void forgetCloudSite(id, site)}
            removeLabel={t.privacy.forget}
            note={t.privacy.forgetNote}
          />
        ))}
      <SiteList
        title={t.privacy.readSites}
        empty={t.privacy.readSitesNone}
        sites={(readSites ?? []).map((pattern) => ({ id: pattern, label: patternHost(pattern) }))}
        onRemove={(pattern) => void removeSitePattern(pattern)}
        removeLabel={t.privacy.remove}
      />
    </fieldset>
  );
}

/** "Delete notebook", asked once more before everything goes. */
function DeleteNotebook() {
  const t = useUiText();
  const entries = useNotebook();
  const [asking, setAsking] = useState(false);
  const count = entries?.length ?? 0;
  if (entries !== null && count === 0) {
    return (
      <div className="field">
        <span className="field-label">{t.app.notebook}</span>
        <p className="hint">{t.privacy.notebookEmpty}</p>
      </div>
    );
  }
  return (
    <div className="field">
      <span className="field-label">{t.app.notebook}</span>
      {asking ? (
        <>
          <p className="hint">{t.privacy.deleteNotebookAsk(count)}</p>
          <div className="notice-actions">
            <button
              type="button"
              className="button danger"
              onClick={() => {
                setAsking(false);
                void clearNotebook();
              }}
            >
              {t.privacy.deleteNotebookYes}
            </button>
            <button type="button" className="button secondary" onClick={() => setAsking(false)}>
              {t.privacy.cancel}
            </button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" className="button secondary" disabled={entries === null} onClick={() => setAsking(true)}>
            {t.privacy.deleteNotebook}
          </button>
        </div>
      )}
    </div>
  );
}

function SiteList({
  title,
  empty,
  sites,
  onRemove,
  removeLabel,
  note,
}: {
  title: string;
  empty: string;
  sites: { id: string; label: string }[];
  onRemove: (id: string) => void;
  removeLabel: string;
  /** Said under the list when it is not empty. */
  note?: string;
}) {
  return (
    <div className="field">
      <span className="field-label">{title}</span>
      {sites.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <ul className="site-list">
          {sites.map(({ id, label }) => (
            <li key={id}>
              <span>{label}</span>
              <button type="button" className="link-button" onClick={() => onRemove(id)} aria-label={`${removeLabel} ${label}`}>
                {removeLabel}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && sites.length > 0 && <p className="hint">{note}</p>}
    </div>
  );
}

function useReadSites(): string[] | null {
  const [sites, setSites] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => void listSiteAccess().then((value) => active && setSites(value), () => active && setSites([]));
    refresh();
    const unwatch = watchSiteAccess(refresh);
    return () => {
      active = false;
      unwatch();
    };
  }, []);
  return sites;
}

/** "https://nos.nl/*" → "nos.nl" (with "http://" kept, so it stands out). */
function patternHost(pattern: string): string {
  const match = /^(https?):\/\/([^/]+)\//.exec(pattern);
  if (!match) return pattern;
  return match[1] === 'http' ? `http://${match[2]}` : (match[2] ?? pattern);
}
