import { moveModelHere } from '@/lib/local/local-engine';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import { describeProviderError } from '@/lib/providers/errors';
import { useEngineStatus } from '../hooks/useLocalModel';
import { useUiText } from '../ui-text';

/**
 * The local model runs in another window, and only one window may use the
 * graphics card. Moving it here stops it there (that window's paragraphs
 * show Retry).
 */
export function ElsewhereNotice({ model }: { model: LocalModelId }) {
  const t = useUiText();
  const status = useEngineStatus();
  if (status.kind !== 'error' || status.error.kind !== 'elsewhere') return null;
  return (
    <div className="notice" role="alert">
      <p>{describeProviderError(status.error)}</p>
      <div className="notice-actions">
        <button type="button" className="button" onClick={() => void moveModelHere(model).catch(() => {})}>
          {t.smaller.inThisWindow(getLocalModel(model).label)}
        </button>
      </div>
    </div>
  );
}
