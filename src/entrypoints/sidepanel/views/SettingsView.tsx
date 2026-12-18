import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  HELP_LANGUAGES,
  LIMIT_RANGES,
  PROVIDERS,
  TARGET_LANGUAGES,
  hasErrors,
  validateSettings,
  DEFAULT_CLOUD_MODEL,
  type Limits,
  type Settings,
  type ToolbarOpens,
} from '@/lib/settings/schema';
import { LOCAL_MODELS, formatGigabytes, type LocalModelId } from '@/lib/local/models';
import { saveApiKey, updateSettings } from '@/lib/settings/storage';
import { rebaseDraft, validPatch } from '@/lib/settings/draft';
import { formatUsd } from '@/lib/budget/format';
import { LocalModelDownload } from '../components/LocalModelDownload';
import { ConnectOpenRouter } from '../components/ConnectOpenRouter';
import { PrivacySection } from '../components/PrivacySection';
import { TestConnection } from '../components/TestConnection';
import { useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { describeGpu } from '@/lib/local/device';
import { useSpend } from '../hooks/useSpend';

interface SettingsViewProps {
  settings: Settings;
  apiKey: string;
  localModels: LocalModelId[];
}

type SaveStatus = { kind: 'idle' } | { kind: 'saved' } | { kind: 'error'; message: string };

const SAVED_SHOWN_MS = 2000;

const TOOLBAR_CHOICES: { value: ToolbarOpens; label: string }[] = [
  { value: 'window', label: 'Small window' },
  { value: 'panel', label: 'Side panel' },
];

const LIMIT_FIELDS: { key: keyof Limits; label: string; hint: string }[] = [
  {
    key: 'monthlyBudgetUsd',
    label: 'Monthly budget (USD)',
    hint: 'ReadDial adds up what OpenRouter reports for each request and stops sending when this month’s total, plus a little set aside for requests on their way, would pass this amount. The credit limit of the key on OpenRouter is the hard stop, for all months together.',
  },
  {
    key: 'maxCharsPerRequest',
    label: 'Max characters per request',
    hint: 'A longer paragraph is not simplified or explained, so it is never sent. Only the paragraph counts, not the instructions sent with it.',
  },
  {
    key: 'maxParagraphsPerPage',
    label: 'Max paragraphs per page',
    hint: 'Only the first paragraphs of very long pages are simplified.',
  },
];

function SpendSummary({ budgetUsd }: { budgetUsd: number }) {
  const spend = useSpend();
  if (!spend) return null;
  const share = budgetUsd > 0 ? Math.min(1, spend.costUsd / budgetUsd) : 1;

  return (
    <div className="field spend">
      <span className="field-label">Spent this month (estimate)</span>
      <p className="spend-amount">
        ${formatUsd(spend.costUsd)} of ${formatUsd(budgetUsd)} · {spend.requests} request
        {spend.requests === 1 ? '' : 's'}
      </p>
      <div
        className="meter"
        role="meter"
        aria-label="Share of monthly budget spent"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <div className="meter-fill" style={{ width: `${share * 100}%` }} />
      </div>
      {spend.requestsWithoutCost > 0 && (
        <p className="hint">{spend.requestsWithoutCost} request(s) had no reported cost and are not counted.</p>
      )}
      {(spend.interruptedRequests ?? 0) > 0 && (
        <p className="hint">
          {spend.interruptedRequests} request(s) were stopped on the way; OpenRouter may have charged for them, and they
          are not counted.
        </p>
      )}
      <p className="hint">
        Counted by ReadDial from what OpenRouter reports. The exact amount is on your{' '}
        <a href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">
          OpenRouter activity page
        </a>
        .
      </p>
    </div>
  );
}

export function SettingsView({ settings, apiKey, localModels }: SettingsViewProps) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: 'idle' });
  const id = useId();
  const device = useSetupAdvice();
  const support = useLocalSupport();

  // If storage changes elsewhere (another window), show the new values, but
  // keep what the reader is changing here.
  const baseRef = useRef(settings);
  useEffect(() => {
    const base = baseRef.current;
    baseRef.current = settings;
    setDraft((current) => rebaseDraft(current, base, settings));
  }, [settings]);
  const baseKeyRef = useRef(apiKey);
  useEffect(() => {
    const base = baseKeyRef.current;
    baseKeyRef.current = apiKey;
    setKeyDraft((current) => (current.trim() === base ? apiKey : current));
  }, [apiKey]);

  const errors = validateSettings(draft);

  // "Saved" goes away by itself after a moment.
  useEffect(() => {
    if (status.kind !== 'saved') return;
    const timer = setTimeout(() => setStatus({ kind: 'idle' }), SAVED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [status]);

  /**
   * Saves what changed and is valid: nothing to forget. Only what was changed
   * here, so a change saved in another window meanwhile stays.
   */
  async function save(next: Settings, key: string = keyDraft) {
    const patch = validPatch(settings, next, validateSettings(next));
    const keyChanged = key.trim() !== apiKey;
    if (Object.keys(patch).length === 0 && !keyChanged) return;
    try {
      await Promise.all([
        Object.keys(patch).length > 0 ? updateSettings(patch) : Promise.resolve(),
        keyChanged ? saveApiKey(key) : Promise.resolve(),
      ]);
      setStatus({ kind: 'saved' });
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  /** A choice is saved at once; a typed value (`now` false) when the reader leaves its field. */
  function update(patch: Partial<Settings>, now = true) {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (now) void save(next);
    else setStatus({ kind: 'idle' });
  }

  function updateLimit(key: keyof Limits, value: number) {
    setDraft((prev) => ({ ...prev, limits: { ...prev.limits, [key]: value } }));
    setStatus({ kind: 'idle' });
  }

  /** Enter in a field saves it, as leaving it does. */
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void save(draft);
  }

  async function handleRemoveKey() {
    await saveApiKey('');
    setKeyDraft('');
    setStatus({ kind: 'idle' });
  }

  return (
    <form className="view settings" onSubmit={handleSubmit} noValidate>
      <fieldset>
        <legend>Reading</legend>

        <label className="field">
          <span className="field-label">I am reading in</span>
          <select
            value={draft.targetLanguage}
            onChange={(e) => update({ targetLanguage: e.target.value as Settings['targetLanguage'] })}
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">Explain words in</span>
          <select
            value={draft.helpLanguage}
            onChange={(e) => update({ helpLanguage: e.target.value as Settings['helpLanguage'] })}
          >
            {HELP_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </label>

        <div className="field" role="radiogroup" aria-labelledby={`${id}-toolbar`}>
          <span className="field-label" id={`${id}-toolbar`}>
            Toolbar button opens
          </span>
          <div className="segmented">
            {TOOLBAR_CHOICES.map(({ value, label }) => (
              <label key={value} className="segment">
                <input
                  type="radio"
                  name="toolbarOpens"
                  value={value}
                  checked={draft.toolbarOpens === value}
                  onChange={() => update({ toolbarOpens: value })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <p className="hint">
            With the cloud model, the small window lets you simplify the texts you click on a page without this panel.
            With a local model, the button always opens this panel.
          </p>
        </div>
      </fieldset>

      <fieldset>
        <legend>Model</legend>

        <label className="field">
          <span className="field-label">Provider</span>
          <select
            value={draft.provider}
            onChange={(e) => update({ provider: e.target.value as Settings['provider'] })}
          >
            {PROVIDERS.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>

        {draft.provider === 'webllm' ? (
          <>
            {support?.ok === false && (
              <div className="notice error-notice">
                <p>{support.reason} Choose the cloud provider instead.</p>
              </div>
            )}
            <div className="field" role="radiogroup" aria-labelledby={`${id}-local`}>
              <span className="field-label" id={`${id}-local`}>
                Local model
              </span>
              {LOCAL_MODELS.map((model) => (
                <label key={model.id} className="model-option">
                  <input
                    type="radio"
                    name="localModel"
                    value={model.id}
                    checked={draft.localModel === model.id}
                    onChange={() => update({ localModel: model.id })}
                  />
                  <span>
                    {model.label}
                    {device?.advice.choice === 'local' && device.advice.model === model.id && (
                      <span className="suggested"> · suggested for this computer</span>
                    )}
                    <span className="hint">
                      {' '}
                      {formatGigabytes(model.downloadBytes)} download, about {formatGigabytes(model.vramMb * 1e6)} of
                      graphics memory. {model.hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {device && device.signals.canRunLocal && (
              // Only for those who want to know why a model is suggested.
              <details className="device-details">
                <summary>This computer</summary>
                <p className="hint">
                  {describeGpu(device.signals)}. {device.advice.reasons.join(' ')}
                </p>
              </details>
            )}
            {support?.ok && (
              <LocalModelDownload model={draft.localModel} downloaded={localModels.includes(draft.localModel)} />
            )}
          </>
        ) : (
          <>
            <ConnectOpenRouter settings={settings} hasKey={apiKey !== ''} primary={apiKey === ''} />
            <div className="field">
              <label className="field-label" htmlFor={`${id}-key`}>
                {apiKey === '' ? 'Or paste an API key' : 'API key'}
              </label>
              <div className="input-row">
                <input
                  id={`${id}-key`}
                  type={showKey ? 'text' : 'password'}
                  value={keyDraft}
                  onChange={(e) => {
                    setKeyDraft(e.target.value);
                    setStatus({ kind: 'idle' });
                  }}
                  onBlur={() => void save(draft, keyDraft)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-or-…"
                />
                <button type="button" className="button secondary" onClick={() => setShowKey((v) => !v)}>
                  {showKey ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="hint">
                Stored only in this browser. It is never synced and is sent only to the provider above.
                Tip: give this key a credit limit in your OpenRouter account as a second safety net.
              </p>
              {apiKey !== '' && (
                <button type="button" className="link-button" onClick={handleRemoveKey}>
                  Remove saved key
                </button>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor={`${id}-model`}>
                Model id
              </label>
              <input
                id={`${id}-model`}
                type="text"
                value={draft.model}
                onChange={(e) => update({ model: e.target.value }, false)}
                onBlur={() => void save(draft)}
                spellCheck={false}
                placeholder={DEFAULT_CLOUD_MODEL}
                aria-invalid={errors.model ? true : undefined}
              />
              <p className="hint">
                Copy a model id from{' '}
                <a href="https://openrouter.ai/models" target="_blank" rel="noreferrer">
                  openrouter.ai/models
                </a>
                .
              </p>
              {errors.model && <p className="error">{errors.model}</p>}
            </div>

            <TestConnection
              settings={draft}
              apiKey={keyDraft}
              disabled={keyDraft.trim() === '' || draft.model.trim() === '' || hasErrors(errors)}
            />
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>Limits</legend>
        <SpendSummary budgetUsd={settings.limits.monthlyBudgetUsd} />
        {LIMIT_FIELDS.map(({ key, label, hint }) => {
          const range = LIMIT_RANGES[key];
          const value = draft.limits[key];
          return (
            <div className="field" key={key}>
              <label className="field-label" htmlFor={`${id}-${key}`}>
                {label}
              </label>
              <input
                id={`${id}-${key}`}
                type="number"
                min={range.min}
                max={range.max}
                step={range.step}
                value={Number.isNaN(value) ? '' : value}
                onChange={(e) => updateLimit(key, e.target.valueAsNumber)}
                onBlur={() => void save(draft)}
                aria-invalid={errors[key] ? true : undefined}
              />
              <p className="hint">{hint}</p>
              {errors[key] && <p className="error">{errors[key]}</p>}
            </div>
          );
        })}
      </fieldset>

      <PrivacySection settings={settings} hasKey={apiKey !== ''} localModels={localModels} />

      {/* No Save button: every change is saved by itself. This one only lets Enter in a field save it. */}
      <button type="submit" className="visually-hidden" tabIndex={-1} aria-hidden="true">
        Save
      </button>
      <p className={`save-status${status.kind === 'idle' ? '' : ' shown'}`} role="status">
        {status.kind === 'saved' && 'Saved'}
        {status.kind === 'error' && `Could not save: ${status.message}`}
      </p>
    </form>
  );
}
