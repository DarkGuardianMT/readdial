import { smallerModelAfter } from '@/lib/local/device';
import { getLocalModel, formatGigabytes } from '@/lib/local/models';
import { usesBuiltInModel, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { useEngineStatus } from '../hooks/useLocalModel';
import { useUiText } from '../ui-text';

/**
 * When the chosen local model failed on this graphics card, usually for lack
 * of graphics memory: offers the smaller model in one click.
 */
export function SmallerModelOffer({ settings }: { settings: Settings }) {
  const t = useUiText();
  const status = useEngineStatus();
  if (!usesBuiltInModel(settings) || status.kind !== 'error' || status.model !== settings.localModel) return null;
  const offer = smallerModelAfter(status.error, settings.localModel);
  if (!offer) return null;
  const current = getLocalModel(settings.localModel);
  const smaller = getLocalModel(offer.model);
  return (
    <div className="notice smaller-offer" role="alert">
      <p>
        {t.smaller.failed(
          current.label,
          offer.memory,
          formatGigabytes(current.vramMb * 1e6),
          smaller.label,
          formatGigabytes(smaller.vramMb * 1e6),
          formatGigabytes(smaller.downloadBytes),
        )}
      </p>
      <div className="notice-actions">
        <button type="button" className="button" onClick={() => void updateSettings({ localModel: offer.model })}>
          {t.smaller.use(smaller.label)}
        </button>
      </div>
    </div>
  );
}
