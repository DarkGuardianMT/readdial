import { describeGpu } from '@/lib/local/device';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { ConnectOpenRouter } from './ConnectOpenRouter';
import { LocalModelDownload } from './LocalModelDownload';
import { SmallerModelOffer } from './SmallerModelOffer';
import { useUiText } from '../ui-text';

interface SetupChoiceProps {
  settings: Settings;
  localModels: LocalModelId[];
  onOpenSettings: () => void;
}

/**
 * Shown until there is a model to work with. The local model comes first: no
 * account, no key, no cost. The cloud is the way out for computers that cannot
 * run it and for readers who want better quality.
 */
export function SetupChoice({ settings, localModels, onOpenSettings }: SetupChoiceProps) {
  const t = useUiText();
  const support = useLocalSupport();
  const device = useSetupAdvice();
  const advice = device?.advice;
  // The cloud goes first when this computer cannot run a local model, or is unlikely to run one well.
  const cloudFirst = support?.ok === false || advice?.choice === 'cloud';

  async function chooseCloud() {
    await updateSettings({ provider: 'openrouter' });
    onOpenSettings();
  }

  return (
    <section className="setup" aria-labelledby="setup-title">
      <h2 id="setup-title">{t.setup.title}</h2>

      <div className="setup-option">
        <h3>{t.setup.local}</h3>
        {support?.ok === false ? (
          <p>{t.setup.localCannot(support.reason)}</p>
        ) : (
          <>
            <p>{t.setup.localText}</p>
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
      </div>

      <div className="setup-option">
        <h3>{t.setup.cloud}</h3>
        <p>{t.setup.cloudText}</p>
        <ConnectOpenRouter settings={settings} hasKey={false} primary={cloudFirst} />
        <p className="hint">
          {t.setup.haveKey}{' '}
          <button type="button" className="link-button" onClick={() => void chooseCloud()}>
            {t.setup.pasteInSettings}
          </button>
        </p>
      </div>

      <p className="hint">{t.setup.later}</p>
    </section>
  );
}
