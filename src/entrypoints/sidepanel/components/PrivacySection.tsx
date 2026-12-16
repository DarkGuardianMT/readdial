import { useEffect, useState } from 'react';
import { listSiteAccess, removeSitePattern, watchSiteAccess } from '@/lib/extract/site-access';
import { LOCAL_MODELS, formatGigabytes, type LocalModelId } from '@/lib/local/models';
import { cloudSiteLabel, forgetCloudSite } from '@/lib/settings/cloud-sites';
import type { Settings } from '@/lib/settings/schema';
import { chromeTranslatorApi } from '@/lib/translate/chrome-translator';
import { useCloudSites } from '../hooks/useCloudSites';

interface PrivacySectionProps {
  /** The saved settings: this describes what happens now, not the unsaved form. */
  settings: Settings;
  hasKey: boolean;
  localModels: LocalModelId[];
}

/** Where the text goes, what is kept in this browser, and which sites are allowed. */
export function PrivacySection({ settings, hasKey, localModels }: PrivacySectionProps) {
  const cloudSites = useCloudSites();
  const readSites = useReadSites();
  const local = settings.provider === 'webllm';
  const models = LOCAL_MODELS.filter((model) => localModels.includes(model.id));

  return (
    <fieldset>
      <legend>Privacy</legend>

      <div className="field">
        <span className="field-label">Where the text goes</span>
        {local ? (
          <p className="hint">
            Simplifying and explaining send it nowhere: the local model runs on this computer
            {chromeTranslatorApi() ? ', and so does Chrome’s translation of a sentence you click' : ''}. ReadDial has
            no server of its own.
          </p>
        ) : (
          <p className="hint">
            The paragraphs ReadDial simplifies, and the ones you ask about, go to OpenRouter, which passes them to the
            model ({settings.model || 'none chosen'}). ReadDial asks once per site before the first one is sent; after that, articles you open on that site while the panel is open can be sent by themselves. Text you paste while a cloud model is chosen is sent without asking; a note above the paste box says so. Text you pasted before that is asked about first.
            OpenRouter’s{' '}
            <a href="https://openrouter.ai/privacy" target="_blank" rel="noreferrer">
              privacy policy
            </a>{' '}
            says what happens there. ReadDial has no server of its own.
          </p>
        )}
        <p className="hint">
          The “Google Translate” links send a paragraph or sentence to Google, only when you click one. They open a new
          tab with the text in the address, so it can stay in your browser history.
        </p>
      </div>

      <div className="field">
        <span className="field-label">Kept in this browser only</span>
        <ul className="privacy-list">
          <li>Your settings and this month’s spending counter.</li>
          {hasKey && <li>Your OpenRouter key. It is sent only to OpenRouter and never synced to your Google account.</li>}
          <li>The sites you allowed, listed below.</li>
          {models.length > 0 && (
            <li>
              Local model{models.length === 1 ? '' : 's'}:{' '}
              {models.map((model) => `${model.label} (${formatGigabytes(model.downloadBytes)})`).join(', ')}. Remove
              them under Model.
            </li>
          )}
        </ul>
        <p className="hint">
          ReadDial does not save the pages you read or the answers: they are gone when the panel closes. What you sent
          to OpenRouter or Google is kept by their own rules.
        </p>
      </div>

      <SiteList
        title="Sites allowed to send text to the cloud"
        empty="None yet."
        sites={(cloudSites ?? []).map((site) => ({ id: site, label: cloudSiteLabel(site) }))}
        onRemove={(site) => void forgetCloudSite(site)}
        removeLabel="Forget"
        note="Forget stops new requests at once, in every window. Text that was already sent cannot be taken back."
      />
      <SiteList
        title="Sites ReadDial may read without a click on its button"
        empty="None. ReadDial reads a page when you click its toolbar button, and the next ones you open in that tab on the same site while the panel is open."
        sites={(readSites ?? []).map((pattern) => ({ id: pattern, label: patternHost(pattern) }))}
        onRemove={(pattern) => void removeSitePattern(pattern)}
        removeLabel="Remove"
      />
    </fieldset>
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
