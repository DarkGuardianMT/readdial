import { useEffect, useRef, useState } from 'react';
import { describeGpu, modelToOffer, SMALL } from '@/lib/local/device';
import { downloadMinutes, formatGigabytes, getLocalModel, type LocalModelId } from '@/lib/local/models';
import {
  HELP_LANGUAGES,
  LEVELS,
  setupGoesOn,
  usesBuiltInModel,
  type ProviderId,
  type Settings,
} from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { clearSignIn } from '@/lib/providers/chatgpt-connect';
import type { ChatGptConnection } from '@/lib/providers/chatgpt-session';
import { uiText as uiTextIn } from '@/lib/i18n';
import { useEngineStatus, useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { ConnectChatGpt } from './ConnectChatGpt';
import { ChooseOllamaModel, ConnectOllama } from './ConnectOllama';
import { ConnectOpenRouter } from './ConnectOpenRouter';
import { LocalModelDownload } from './LocalModelDownload';
import { SmallerModelOffer } from './SmallerModelOffer';
import { useUiText } from '../ui-text';

interface SetupChoiceProps {
  settings: Settings;
  /** A cloud key or a ChatGPT connection is here, whichever provider is chosen. */
  cloudReady: boolean;
  chatGpt: ChatGptConnection;
  localModels: LocalModelId[];
  onOpenSettings: () => void;
  /** Start with the choice between the ways: the one chosen before turned out not to work. */
  chooseAgain?: boolean;
}

type Step = { n: 1 } | { n: 2 } | { n: 3; path: ProviderId };

const modelStep = (path: ProviderId): Step => ({ n: 3, path });

/** Steps of setup; the last one, how to read, is ReadyStep, shown once a model is ready. */
export const SETUP_STEPS = 4;

/**
 * Shown until there is a model to work with, in three short steps: the
 * reader's language and level, which of the ways, then the download or the
 * sign-in. The local model is offered first: no account, no key, no cost.
 * Then ChatGPT, whose plan many readers have already, and last OpenRouter,
 * which needs an account and credit of its own. Both clouds are the way out for
 * computers that cannot run a local model and for readers who want better quality.
 * Ollama is a quiet line below them: only for readers who have it already.
 *
 * A reader who chose a model before (see setupGoesOn) lands on the step for
 * the one that is missing. After a finished setup that is no numbered step of
 * a welcome any more, only what the model chosen in Settings still needs.
 */
export function SetupChoice({ settings, cloudReady, chatGpt, localModels, onOpenSettings, chooseAgain }: SetupChoiceProps) {
  const t = useUiText();
  const support = useLocalSupport();
  const device = useSetupAdvice();
  const engine = useEngineStatus();
  const advice = device?.advice;
  // No way is suggested when this computer cannot run a local model, or is unlikely to
  // run one well: ReadDial cannot know whether the reader has a ChatGPT plan.
  const notLocal = support?.ok === false || advice?.choice === 'cloud';
  const other = advice ? modelToOffer(advice, settings.localModel) : null;
  // A download that is already running (the panel was closed meanwhile) goes straight to its step.
  // Not with the cloud chosen: then the local model may still be loading from before, and what is missing is the key.
  const busy =
    usesBuiltInModel(settings) &&
    (engine.kind === 'downloading' || engine.kind === 'loading' || engine.kind === 'preparing');
  const [step, setStep] = useState<Step>(() =>
    chooseAgain ? { n: 2 } : busy ? { n: 3, path: 'webllm' } : setupGoesOn(settings, cloudReady, localModels) ? modelStep(settings.provider) : { n: 1 },
  );
  const finishedBefore = settings.readerTipSeen;
  const [ollamaConnected, setOllamaConnected] = useState(false);
  // Another provider picked in Settings meanwhile: its own step.
  const { provider } = settings;
  const shownProvider = useRef(provider);
  useEffect(() => {
    if (shownProvider.current === provider) return;
    shownProvider.current = provider;
    setStep(modelStep(provider));
  }, [provider]);

  // The way back for a reader who only looked around in Settings: a model that is here already.
  const ready = finishedBefore && !busy ? localModels[0] : undefined;
  const goOn = ready !== undefined && (
    <button
      type="button"
      className="button secondary"
      onClick={() => void updateSettings({ provider: 'webllm', localModel: ready })}
    >
      {t.setup.goOnWith(getLocalModel(ready).label)}
    </button>
  );

  async function pasteKey() {
    await updateSettings({ provider: 'openrouter' });
    onOpenSettings();
  }

  const back = (to: Step) => (
    <button type="button" className="link-button setup-back" onClick={() => setStep(to)}>
      ← {t.setup.back}
    </button>
  );

  return (
    <section className="setup" aria-labelledby="setup-title">
      {!finishedBefore && <p className="setup-step">{t.setup.step(step.n, SETUP_STEPS)}</p>}

      {step.n === 1 && (
        <>
          <h2 id="setup-title">{t.setup.welcome}</h2>
          <p>{t.setup.welcomeText}</p>

          <label className="field">
            <span className="field-label">{t.settings.explainIn}</span>
            <select
              value={settings.helpLanguage}
              onChange={(e) => void updateSettings({ helpLanguage: e.target.value as Settings['helpLanguage'] })}
            >
              {HELP_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {/* Each in its own language, so a reader finds theirs whatever the panel shows. */}
                  {uiTextIn(lang.code).languages[lang.code]}
                </option>
              ))}
            </select>
          </label>

          <div className="field" role="radiogroup" aria-labelledby="setup-level">
            <span className="field-label" id="setup-level">
              {t.setup.yourLevel}
            </span>
            <div className="level-list">
              {LEVELS.map((level) => (
                <label key={level} className="level-option">
                  <input
                    type="radio"
                    name="setup-level"
                    value={level}
                    checked={settings.levels[settings.readingLanguages[0] ?? 'nl'] === level}
                    // One question at the start: the same level in every language, each changed later at the top of the panel.
                    onChange={() => void updateSettings({ levels: { nl: level, en: level } })}
                  />
                  <span>
                    <strong>{level}</strong> {t.setup.levels[level]}
                  </span>
                </label>
              ))}
            </div>
            <p className="hint">{t.setup.levelLater}</p>
          </div>

          <button type="button" className="button" onClick={() => setStep({ n: 2 })}>
            {t.setup.next}
          </button>
        </>
      )}

      {step.n === 2 && (
        <>
          {!finishedBefore && back({ n: 1 })}
          <h2 id="setup-title">{t.setup.title}</h2>

          <button
            type="button"
            className="setup-option choice"
            disabled={support?.ok === false}
            onClick={() => {
              void updateSettings({ provider: 'webllm' });
              setStep({ n: 3, path: 'webllm' });
            }}
          >
            <span className="choice-head">
              <strong>{t.setup.local}</strong>
              {support?.ok !== false && !notLocal && <span className="badge">{t.setup.recommended}</span>}
            </span>
            <span>{support?.ok === false ? t.setup.localCannot(support.reason) : t.setup.localText}</span>
            {support?.ok !== false && <span className="choice-note">{t.setup.localCaution}</span>}
          </button>

          <button
            type="button"
            className="setup-option choice"
            onClick={() => {
              // How an earlier try went no longer matters.
              void clearSignIn();
              void updateSettings({ provider: 'chatgpt' });
              setStep({ n: 3, path: 'chatgpt' });
            }}
          >
            <span className="choice-head">
              <strong>{t.setup.chatgpt}</strong>
            </span>
            <span>{t.setup.chatgptText}</span>
            <span className="choice-note">{t.setup.chatgptWhat}</span>
          </button>

          <button type="button" className="setup-option choice" onClick={() => setStep({ n: 3, path: 'openrouter' })}>
            <span className="choice-head">
              <strong>{t.setup.openrouter}</strong>
            </span>
            <span>{t.setup.openrouterText}</span>
            <span className="choice-note">{t.setup.openrouterWhat}</span>
          </button>

          <button type="button" className="ollama-row" onClick={() => setStep({ n: 3, path: 'ollama' })}>
            <strong>{t.ollama.row}</strong>
            <span className="hint">{t.ollama.rowText}</span>
          </button>

          <p className="hint">{t.setup.later}</p>
        </>
      )}

      {step.n === 3 && step.path === 'webllm' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{t.setup.prepareLocal}</h2>
          {finishedBefore && !busy && <p>{t.setup.localMissing(getLocalModel(settings.localModel).label)}</p>}
          {goOn}
          <SmallerModelOffer settings={settings} />
          {device && !busy && (
            <div className="device-advice">
              <p className="device-line">
                {t.setup.thisComputer(describeGpu(device.signals))}
                {device.signals.memoryGb !== null && t.setup.memory(device.signals.memoryGb)}.
              </p>
              {advice?.choice === 'cloud' ? (
                <p>
                  <strong>{t.setup.cloudSuggested}</strong> {advice.reasons.join(' ')}
                </p>
              ) : (
                advice && (
                  <p>
                    <strong>
                      {advice.confidence === 'likely' ? t.setup.suggested : t.setup.probablyBest}: {getLocalModel(advice.model).label}.
                    </strong>{' '}
                    {advice.reasons.join(' ')}
                  </p>
                )
              )}
              {other && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void updateSettings({ localModel: other })}
                >
                  {t.setup.useInstead(getLocalModel(other).label, getLocalModel(settings.localModel).label)}
                </button>
              )}
              <p className="hint">{t.setup.guess}</p>
            </div>
          )}
          {support && (
            <div className="setup-model">
              {!busy && <strong>{getLocalModel(settings.localModel).label}</strong>}
              {!busy && <ModelFacts model={settings.localModel} />}
              {!busy && settings.localModel === SMALL && <span className="hint">{t.setup.smallerNote}</span>}
              <LocalModelDownload
                model={settings.localModel}
                downloaded={localModels.includes(settings.localModel)}
                onStart={() => void updateSettings({ provider: 'webllm' })}
              />
            </div>
          )}
        </>
      )}

      {step.n === 3 && step.path === 'ollama' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{ollamaConnected ? t.ollama.chooseTitle : t.ollama.connectTitle}</h2>
          {finishedBefore && provider === 'ollama' && <p>{t.ollama.missing}</p>}
          {goOn}
          <ConnectOllama onConnected={setOllamaConnected}>
            {(models) => (
              <ChooseOllamaModel
                models={models}
                current={settings.ollamaModel}
                // Only now: until a model is picked, the one from before stays in use.
                onUse={(ollamaModel) => void updateSettings({ provider: 'ollama', ollamaModel })}
              />
            )}
          </ConnectOllama>
        </>
      )}

      {step.n === 3 && step.path === 'chatgpt' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{t.setup.prepareChatGpt}</h2>
          {chatGpt.ended ? (
            <div className="notice error-notice" role="alert">
              <p>
                <strong>{t.chatgpt.ended}</strong>
                {t.chatgpt.endedHow}
              </p>
            </div>
          ) : (
            finishedBefore && <p>{t.setup.chatgptMissing}</p>
          )}
          {goOn}
          <p>{t.chatgpt.intro}</p>
          <ConnectChatGpt />
        </>
      )}

      {step.n === 3 && step.path === 'openrouter' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{t.setup.prepareCloud}</h2>
          {finishedBefore && <p>{t.setup.cloudMissing}</p>}
          {goOn}
          <p>{t.setup.cloudIntro}</p>
          <p>{t.setup.cloudIntroCost}</p>
          <ConnectOpenRouter settings={settings} hasKey={false} primary />
          <p className="hint">
            {t.setup.haveKey}{' '}
            <button type="button" className="link-button" onClick={() => void pasteKey()}>
              {t.setup.pasteInSettings}
            </button>
          </p>
        </>
      )}
    </section>
  );
}

/** "2.4 GB download · needs a graphics card with 6 GB of its own memory · usually 3–16 minutes". */
function ModelFacts({ model }: { model: LocalModelId }) {
  const t = useUiText();
  const { downloadBytes, cardGb } = getLocalModel(model);
  const { fast, slow } = downloadMinutes(downloadBytes);
  return <span className="hint">{t.setup.modelFacts(formatGigabytes(downloadBytes), cardGb ?? null, fast, slow)}</span>;
}
