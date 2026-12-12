import { describeGpu } from '@/lib/local/device';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import { saveSettings } from '@/lib/settings/storage';
import { useLocalSupport, useSetupAdvice } from '../hooks/useLocalModel';
import { ConnectOpenRouter } from './ConnectOpenRouter';
import { LocalModelDownload } from './LocalModelDownload';
import { SmallerModelOffer } from './SmallerModelOffer';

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
  const support = useLocalSupport();
  const device = useSetupAdvice();
  const advice = device?.advice;
  // The cloud goes first when this computer cannot run a local model, or is unlikely to run one well.
  const cloudFirst = support?.ok === false || advice?.choice === 'cloud';

  async function chooseCloud() {
    await saveSettings({ ...settings, provider: 'openrouter' });
    onOpenSettings();
  }

  return (
    <section className="setup" aria-labelledby="setup-title">
      <h2 id="setup-title">Choose how ReadDial simplifies text</h2>

      <div className="setup-option">
        <h3>On this device</h3>
        {support?.ok === false ? (
          <p>{support.reason} Use a cloud model instead.</p>
        ) : (
          <>
            <p>
              Free, no account. The text you read never leaves your computer. It makes more mistakes than a cloud model:
              check the original when it matters.
            </p>
            <SmallerModelOffer settings={settings} />
            {support && (
              <LocalModelDownload
                model={settings.localModel}
                downloaded={localModels.includes(settings.localModel)}
                onStart={() => void saveSettings({ ...settings, provider: 'webllm' })}
              />
            )}
            {device && (
              <div className="device-advice">
                <p className="device-line">
                  This computer: {describeGpu(device.signals)}
                  {device.signals.memoryGb !== null &&
                    `, ${device.signals.memoryGb >= 8 ? '8 GB or more' : `about ${device.signals.memoryGb} GB`} of memory`}
                  .
                </p>
                {advice?.choice === 'cloud' ? (
                  <p>
                    <strong>The cloud is suggested.</strong> {advice.reasons.join(' ')}
                  </p>
                ) : (
                  advice && (
                    <p>
                      <strong>
                        {advice.confidence === 'likely' ? 'Suggested' : 'Probably best'}: {getLocalModel(advice.model).label}.
                      </strong>{' '}
                      {advice.reasons.join(' ')}
                    </p>
                  )
                )}
                {advice && advice.model !== settings.localModel && advice.choice === 'local' && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void saveSettings({ ...settings, localModel: advice.model })}
                  >
                    Use {getLocalModel(advice.model).label} instead of {getLocalModel(settings.localModel).label}
                  </button>
                )}
                <p className="hint">This is a guess. Once it runs, ReadDial tells you if reading is slow.</p>
              </div>
            )}
          </>
        )}
      </div>

      <div className="setup-option">
        <h3>In the cloud</h3>
        <p>
          Better quality and faster on most computers. You need an OpenRouter account, and the paragraphs you read
          are sent to OpenRouter.
        </p>
        <ConnectOpenRouter settings={settings} hasKey={false} primary={cloudFirst} />
        <p className="hint">
          Have a key already?{' '}
          <button type="button" className="link-button" onClick={() => void chooseCloud()}>
            Paste it in Settings
          </button>
        </p>
      </div>

      <p className="hint">You can change this later in Settings. Reading the original text works without a model.</p>
    </section>
  );
}
