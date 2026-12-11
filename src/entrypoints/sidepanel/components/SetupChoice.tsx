import { LOCAL_MODELS, type LocalModelId } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import { saveSettings } from '@/lib/settings/storage';
import { useLocalSupport } from '../hooks/useLocalModel';
import { ConnectOpenRouter } from './ConnectOpenRouter';
import { LocalModelDownload } from './LocalModelDownload';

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
            {support && (
              <LocalModelDownload
                model={settings.localModel}
                downloaded={localModels.includes(settings.localModel)}
                onStart={() => void saveSettings({ ...settings, provider: 'webllm' })}
              />
            )}
            {settings.localModel === LOCAL_MODELS[0].id && (
              <p className="hint">Less than 6 GB of graphics memory? Settings has smaller models.</p>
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
        <ConnectOpenRouter settings={settings} hasKey={false} primary={support?.ok === false} />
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
