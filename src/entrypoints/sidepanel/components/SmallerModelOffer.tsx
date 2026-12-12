import { smallerModelAfter } from '@/lib/local/device';
import { getLocalModel, formatGigabytes } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import { saveSettings } from '@/lib/settings/storage';
import { useEngineStatus } from '../hooks/useLocalModel';

/**
 * When the chosen local model failed on this graphics card, usually for lack
 * of graphics memory: offers the smaller model in one click.
 */
export function SmallerModelOffer({ settings }: { settings: Settings }) {
  const status = useEngineStatus();
  if (settings.provider !== 'webllm' || status.kind !== 'error' || status.model !== settings.localModel) return null;
  const offer = smallerModelAfter(status.error, settings.localModel);
  if (!offer) return null;
  const current = getLocalModel(settings.localModel);
  const smaller = getLocalModel(offer.model);
  return (
    <div className="notice smaller-offer" role="alert">
      <p>
        {current.label} could not run on this graphics card
        {offer.memory ? ', most likely because it has too little graphics memory' : ''}. {current.label} needs about{' '}
        {formatGigabytes(current.vramMb * 1e6)} of it; {smaller.label} needs about {formatGigabytes(smaller.vramMb * 1e6)} and
        is a {formatGigabytes(smaller.downloadBytes)} download. Its word help is weaker.
      </p>
      <div className="notice-actions">
        <button type="button" className="button" onClick={() => void saveSettings({ ...settings, localModel: offer.model })}>
          Use {smaller.label}
        </button>
      </div>
    </div>
  );
}
