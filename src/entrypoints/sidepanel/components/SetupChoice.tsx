import { useState } from 'react';
import { describeGpu } from '@/lib/local/device';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import { HELP_LANGUAGES, LEVELS, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { uiText as uiTextIn } from '@/lib/i18n';
import { useEngineStatus, useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { ConnectOpenRouter } from './ConnectOpenRouter';
import { LocalModelDownload } from './LocalModelDownload';
import { SmallerModelOffer } from './SmallerModelOffer';
import { useUiText } from '../ui-text';

interface SetupChoiceProps {
  settings: Settings;
  localModels: LocalModelId[];
  onOpenSettings: () => void;
}

type Step = { n: 1 } | { n: 2 } | { n: 3; path: 'local' | 'cloud' };

const STEPS = 3;

/**
 * Shown until there is a model to work with, in three short steps: the
 * reader's language and level, local or cloud, then the download or the
 * OpenRouter sign-in. The local model is offered first: no account, no key,
 * no cost. The cloud is the way out for computers that cannot run it and for
 * readers who want better quality.
 */
export function SetupChoice({ settings, localModels, onOpenSettings }: SetupChoiceProps) {
  const t = useUiText();
  const support = useLocalSupport();
  const device = useSetupAdvice();
  const engine = useEngineStatus();
  const advice = device?.advice;
  // The cloud is suggested when this computer cannot run a local model, or is unlikely to run one well.
  const cloudFirst = support?.ok === false || advice?.choice === 'cloud';
  // A download that is already running (the panel was closed meanwhile) goes straight to its step.
  const busy = engine.kind === 'downloading' || engine.kind === 'loading' || engine.kind === 'preparing';
  const [step, setStep] = useState<Step>(busy ? { n: 3, path: 'local' } : { n: 1 });

  async function chooseCloud() {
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
      <p className="setup-step">{t.setup.step(step.n, STEPS)}</p>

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
          {back({ n: 1 })}
          <h2 id="setup-title">{t.setup.title}</h2>

          <button
            type="button"
            className="setup-option choice"
            disabled={support?.ok === false}
            onClick={() => {
              void updateSettings({ provider: 'webllm' });
              setStep({ n: 3, path: 'local' });
            }}
          >
            <span className="choice-head">
              <strong>{t.setup.local}</strong>
              {support?.ok !== false && !cloudFirst && <span className="badge">{t.setup.recommended}</span>}
            </span>
            <span>{support?.ok === false ? t.setup.localCannot(support.reason) : t.setup.localText}</span>
          </button>

          <button type="button" className="setup-option choice" onClick={() => setStep({ n: 3, path: 'cloud' })}>
            <span className="choice-head">
              <strong>{t.setup.cloud}</strong>
              {cloudFirst && <span className="badge">{t.setup.recommended}</span>}
            </span>
            <span>{t.setup.cloudText}</span>
          </button>

          <p className="hint">{t.setup.later}</p>
        </>
      )}

      {step.n === 3 && step.path === 'local' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{t.setup.prepareLocal}</h2>
          <SmallerModelOffer settings={settings} />
          {support && (
            <LocalModelDownload
              model={settings.localModel}
              downloaded={localModels.includes(settings.localModel)}
              onStart={() => void updateSettings({ provider: 'webllm' })}
            />
          )}
          {device && (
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
              {advice && advice.model !== settings.localModel && advice.choice === 'local' && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void updateSettings({ localModel: advice.model })}
                >
                  {t.setup.useInstead(getLocalModel(advice.model).label, getLocalModel(settings.localModel).label)}
                </button>
              )}
              <p className="hint">{t.setup.guess}</p>
            </div>
          )}
        </>
      )}

      {step.n === 3 && step.path === 'cloud' && (
        <>
          {back({ n: 2 })}
          <h2 id="setup-title">{t.setup.prepareCloud}</h2>
          <p>{t.setup.cloudText}</p>
          <ConnectOpenRouter settings={settings} hasKey={false} primary />
          <p className="hint">
            {t.setup.haveKey}{' '}
            <button type="button" className="link-button" onClick={() => void chooseCloud()}>
              {t.setup.pasteInSettings}
            </button>
          </p>
        </>
      )}
    </section>
  );
}
