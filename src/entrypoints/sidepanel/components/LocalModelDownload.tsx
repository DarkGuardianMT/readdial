import { localEngine, removeLocalModel } from '@/lib/local/local-engine';
import { formatGigabytes, getLocalModel, type LocalModelId } from '@/lib/local/models';
import { describeProviderError } from '@/lib/providers/errors';
import { useEngineStatus } from '../hooks/useLocalModel';

interface LocalModelDownloadProps {
  model: LocalModelId;
  downloaded: boolean;
  /** Runs when the user starts the download, before it begins. */
  onStart?: () => void;
}

/** Download button, progress and "Remove" for one local model. */
export function LocalModelDownload({ model, downloaded, onStart }: LocalModelDownloadProps) {
  const status = useEngineStatus();
  const { label, downloadBytes } = getLocalModel(model);
  const mine = status.kind !== 'idle' && status.model === model ? status : null;
  const otherDownloading = status.kind === 'downloading' && status.model !== model;

  if (!downloaded && (mine?.kind === 'downloading' || mine?.kind === 'loading' || mine?.kind === 'preparing')) {
    const percent = Math.round(mine.progress * 100);
    const text =
      mine.kind === 'downloading'
        ? `Downloading ${label}: ${percent}% of ${formatGigabytes(downloadBytes)}`
        : mine.kind === 'loading'
          ? `Loading ${label}: ${percent}%`
          : `Preparing ${label} for your graphics card. This can take a minute.`;
    return (
      <div className="local-download">
        <p>{text}</p>
        <div
          className="meter"
          role="progressbar"
          aria-label={text}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div className="meter-fill" style={{ width: `${percent}%` }} />
        </div>
        <p className="hint">Keep this panel open. If you stop, the parts already downloaded are kept.</p>
        <div>
          <button type="button" className="button secondary" onClick={() => localEngine.stop()}>
            Stop
          </button>
        </div>
      </div>
    );
  }

  if (downloaded) {
    return (
      <div className="local-download">
        <p>
          {label} is on this device ({formatGigabytes(downloadBytes)}).{' '}
          <button type="button" className="link-button" onClick={() => void removeLocalModel(model)}>
            Remove
          </button>
        </p>
        {mine?.kind === 'error' && <LocalError message={describeProviderError(mine.error)} />}
      </div>
    );
  }

  return (
    <div className="local-download">
      {mine?.kind === 'error' && <LocalError message={describeProviderError(mine.error)} />}
      <div>
        <button
          type="button"
          className="button"
          disabled={otherDownloading}
          onClick={() => {
            onStart?.();
            // Failures show up in the engine's status.
            localEngine.download(model).catch(() => {});
          }}
        >
          Download {label} ({formatGigabytes(downloadBytes)})
        </button>
      </div>
      <p className="hint">
        {otherDownloading
          ? 'Another model is being downloaded.'
          : 'One-time download from Hugging Face. After that it also works without internet.'}
      </p>
    </div>
  );
}

function LocalError({ message }: { message: string }) {
  return (
    <div className="notice error-notice" role="alert">
      <p>{message}</p>
    </div>
  );
}
