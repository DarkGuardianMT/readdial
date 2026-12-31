import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  HELP_LANGUAGES,
  LIMIT_RANGES,
  PROVIDERS,
  TARGET_LANGUAGES,
  hasErrors,
  normalizeReadingLanguages,
  validateSettings,
  DEFAULT_CLOUD_MODEL,
  TEXT_SCALE,
  TEXT_SIZES,
  type Limits,
  type Settings,
  type ToolbarOpens,
} from '@/lib/settings/schema';
import { LOCAL_MODELS, formatGigabytes, type LocalModelId } from '@/lib/local/models';
import { saveApiKey, updateSettings } from '@/lib/settings/storage';
import { rebaseDraft, validPatch } from '@/lib/settings/draft';
import { formatUsd } from '@/lib/budget/format';
import type { ChatGptConnection } from '@/lib/providers/chatgpt-session';
import { ChatGptSettings } from '../components/ChatGptSettings';
import { LocalModelDownload } from '../components/LocalModelDownload';
import { OllamaSettings } from '../components/OllamaSettings';
import { ConnectOpenRouter } from '../components/ConnectOpenRouter';
import { PrivacySection } from '../components/PrivacySection';
import { TestConnection } from '../components/TestConnection';
import { useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { describeGpu } from '@/lib/local/device';
import { useSpend } from '../hooks/useSpend';
import { useUiText } from '../ui-text';
import { uiText as uiTextIn, type UiText } from '@/lib/i18n';

interface SettingsViewProps {
  settings: Settings;
  apiKey: string;
  chatGpt: ChatGptConnection;
  localModels: LocalModelId[];
}

type SaveStatus = { kind: 'idle' } | { kind: 'saved' } | { kind: 'error'; message: string };

const SAVED_SHOWN_MS = 2000;

const TOOLBAR_CHOICES: { value: ToolbarOpens; label: (t: UiText) => string }[] = [
  { value: 'window', label: (t) => t.settings.smallWindow },
  { value: 'panel', label: (t) => t.settings.sidePanel },
];

const LIMIT_FIELDS: { key: keyof Limits; label: (t: UiText) => string; hint: (t: UiText) => string }[] = [
  { key: 'monthlyBudgetUsd', label: (t) => t.settings.budget, hint: (t) => t.settings.budgetHint },
  { key: 'maxCharsPerRequest', label: (t) => t.settings.maxChars, hint: (t) => t.settings.maxCharsHint },
  { key: 'maxParagraphsPerPage', label: (t) => t.settings.maxParagraphs, hint: (t) => t.settings.maxParagraphsHint },
];

function SpendSummary({ budgetUsd }: { budgetUsd: number }) {
  const t = useUiText();
  const spend = useSpend();
  if (!spend) return null;
  const share = budgetUsd > 0 ? Math.min(1, spend.costUsd / budgetUsd) : 1;

  return (
    <div className="field spend">
      <span className="field-label">{t.settings.spent}</span>
      <p className="spend-amount">{t.settings.spentAmount(formatUsd(spend.costUsd), formatUsd(budgetUsd), spend.requests)}</p>
      <div
        className="meter"
        role="meter"
        aria-label={t.settings.meter}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <div className="meter-fill" style={{ width: `${share * 100}%` }} />
      </div>
      {spend.requestsWithoutCost > 0 && (
        <p className="hint">{t.settings.noCost(spend.requestsWithoutCost)}</p>
      )}
      {(spend.interruptedRequests ?? 0) > 0 && (
        <p className="hint">{t.settings.interrupted(spend.interruptedRequests ?? 0)}</p>
      )}
      <p className="hint">
        {t.settings.countedBy}
        <a href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">
          {t.settings.activityPage}
        </a>
        .
      </p>
    </div>
  );
}

export function SettingsView({ settings, apiKey, chatGpt, localModels }: SettingsViewProps) {
  const t = useUiText();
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
  const noCost = draft.provider === 'chatgpt' || draft.provider === 'ollama';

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
        <legend>{t.settings.reading}</legend>

        <div className="field" role="group" aria-labelledby={`${id}-reading`}>
          <span className="field-label" id={`${id}-reading`}>
            {t.settings.readingIn}
          </span>
          <div className="check-row">
            {TARGET_LANGUAGES.map(({ code }) => {
              const on = draft.readingLanguages.includes(code);
              return (
                <label key={code} className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    // At least one: the last one cannot be turned off.
                    disabled={on && draft.readingLanguages.length === 1}
                    onChange={() =>
                      update({
                        readingLanguages: normalizeReadingLanguages(
                          on ? draft.readingLanguages.filter((other) => other !== code) : [...draft.readingLanguages, code],
                        ),
                      })
                    }
                  />
                  <span>{t.languages[code]}</span>
                </label>
              );
            })}
          </div>
          <p className="hint">{t.settings.readingHint}</p>
        </div>

        <label className="field">
          <span className="field-label">{t.settings.explainIn}</span>
          <select
            value={draft.helpLanguage}
            onChange={(e) => update({ helpLanguage: e.target.value as Settings['helpLanguage'] })}
          >
            {HELP_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {/* Each in its own language, so a reader can find theirs whatever the interface shows. */}
                {uiTextIn(lang.code).languages[lang.code]}
              </option>
            ))}
          </select>
          <span className="hint">{t.settings.explainHint}</span>
        </label>

        <div className="field" role="radiogroup" aria-labelledby={`${id}-text-size`}>
          <span className="field-label" id={`${id}-text-size`}>
            {t.settings.textSize}
          </span>
          <div className="segmented text-sizes">
            {TEXT_SIZES.map((size) => (
              <label key={size} className="segment" title={t.settings.textSizes[size]}>
                <input
                  type="radio"
                  name="textSize"
                  value={size}
                  checked={draft.textSize === size}
                  onChange={() => update({ textSize: size })}
                />
                {/* A letter at each size shows the choice; its name is for screen readers. */}
                <span>
                  <span aria-hidden="true" style={{ fontSize: `${15 * TEXT_SCALE[size]}px` }}>
                    A
                  </span>
                  <span className="visually-hidden">{t.settings.textSizes[size]}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="hint">{t.settings.textSizeHint}</p>
        </div>

        <div className="field" role="radiogroup" aria-labelledby={`${id}-toolbar`}>
          <span className="field-label" id={`${id}-toolbar`}>
            {t.settings.toolbarOpens}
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
                <span>{label(t)}</span>
              </label>
            ))}
          </div>
          <p className="hint">{t.settings.toolbarHint}</p>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t.settings.model}</legend>

        <label className="field">
          <span className="field-label">{t.settings.provider}</span>
          <select
            value={draft.provider}
            onChange={(e) => update({ provider: e.target.value as Settings['provider'] })}
          >
            {PROVIDERS.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {t.providers[provider.id]}
              </option>
            ))}
          </select>
        </label>

        {draft.provider === 'webllm' ? (
          <>
            {support?.ok === false && (
              <div className="notice error-notice">
                <p>{t.settings.cannotLocal(support.reason)}</p>
              </div>
            )}
            <div className="field" role="radiogroup" aria-labelledby={`${id}-local`}>
              <span className="field-label" id={`${id}-local`}>
                {t.settings.localModel}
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
                      <span className="suggested">{t.settings.suggestedHere}</span>
                    )}
                    <span className="hint">
                      {' '}
                      {t.settings.modelSize(formatGigabytes(model.downloadBytes), formatGigabytes(model.vramMb * 1e6))}{' '}
                      {t.modelHint(model.id, model.hint)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {device && device.signals.canRunLocal && (
              // Only for those who want to know why a model is suggested.
              <details className="device-details">
                <summary>{t.settings.thisComputer}</summary>
                <p className="hint">
                  {describeGpu(device.signals)}. {device.advice.reasons.join(' ')}
                </p>
              </details>
            )}
            {support?.ok && (
              <LocalModelDownload model={draft.localModel} downloaded={localModels.includes(draft.localModel)} />
            )}
          </>
        ) : draft.provider === 'ollama' ? (
          <OllamaSettings settings={settings} onChange={(ollamaModel) => update({ ollamaModel })} />
        ) : draft.provider === 'chatgpt' ? (
          <ChatGptSettings settings={settings} chatGpt={chatGpt} />
        ) : (
          <>
            <ConnectOpenRouter settings={settings} hasKey={apiKey !== ''} primary={apiKey === ''} />
            <div className="field">
              <label className="field-label" htmlFor={`${id}-key`}>
                {apiKey === '' ? t.settings.pasteKey : t.settings.apiKey}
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
                  {showKey ? t.settings.hide : t.settings.show}
                </button>
              </div>
              <p className="hint">{t.settings.keyHint}</p>
              {apiKey !== '' && (
                <button type="button" className="link-button" onClick={handleRemoveKey}>
                  {t.settings.removeKey}
                </button>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor={`${id}-model`}>
                {t.settings.modelId}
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
                {t.settings.modelIdFrom}
                <a href="https://openrouter.ai/models" target="_blank" rel="noreferrer">
                  openrouter.ai/models
                </a>
                .
              </p>
              {errors.model && <p className="error">{errors.model}</p>}
            </div>

            <TestConnection
              settings={draft}
              credential={keyDraft}
              hint={t.test.hint}
              disabled={keyDraft.trim() === '' || draft.model.trim() === '' || hasErrors(errors)}
            />
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>{t.settings.limits}</legend>
        {/* A ChatGPT plan costs nothing per request; its own limit is on OpenAI's page. Ollama is free. */}
        {!noCost && <SpendSummary budgetUsd={settings.limits.monthlyBudgetUsd} />}
        {LIMIT_FIELDS.filter(({ key }) => !noCost || key !== 'monthlyBudgetUsd').map(({ key, label, hint }) => {
          const range = LIMIT_RANGES[key];
          const value = draft.limits[key];
          return (
            <div className="field" key={key}>
              <label className="field-label" htmlFor={`${id}-${key}`}>
                {label(t)}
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
              <p className="hint">{hint(t)}</p>
              {errors[key] && <p className="error">{errors[key]}</p>}
            </div>
          );
        })}
      </fieldset>

      <PrivacySection settings={settings} hasKey={apiKey !== ''} hasChatGpt={chatGpt.id !== ''} localModels={localModels} />

      {/* No Save button: every change is saved by itself. This one only lets Enter in a field save it. */}
      <button type="submit" className="visually-hidden" tabIndex={-1} aria-hidden="true">
        Save
      </button>
      <p className={`save-status${status.kind === 'idle' ? '' : ' shown'}`} role="status">
        {status.kind === 'saved' && t.settings.saved}
        {status.kind === 'error' && t.settings.couldNotSave(status.message)}
      </p>
    </form>
  );
}
