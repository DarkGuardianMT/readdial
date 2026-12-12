import { useEffect, useState } from 'react';
import { cachedModelFiles, localEngine, onLocalModelRemoved, removeLocalModel } from '@/lib/local/local-engine';
import { formatGigabytes, getLocalModel, type LocalModelId } from '@/lib/local/models';
import { describeProviderError } from '@/lib/providers/errors';
import { useEngineStatus } from '../hooks/useLocalModel';
import { ElsewhereNotice } from './ElsewhereNotice';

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
  const busy = mine?.kind === 'downloading' || mine?.kind === 'loading' || mine?.kind === 'preparing';
  const leftover = useLeftoverFiles(model, !downloaded && !busy, status);

  if (!downloaded && busy) {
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
        {mine?.kind === 'error' &&
          (mine.error.kind === 'elsewhere' ? <ElsewhereNotice model={model} /> : <LocalError message={describeProviderError(mine.error)} />)}
      </div>
    );
  }

  return (
    <div className="local-download">
      {mine?.kind === 'error' &&
          (mine.error.kind === 'elsewhere' ? <ElsewhereNotice model={model} /> : <LocalError message={describeProviderError(mine.error)} />)}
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
      {leftover && (
        <p className="hint">
          {leftover.bytes > 0 ? formatGigabytes(leftover.bytes) : 'Part'} of an unfinished download is on this
          device; downloading again goes on from there.{' '}
          <button type="button" className="link-button" onClick={() => void leftover.remove()}>
            Delete it
          </button>
        </p>
      )}
    </div>
  );
}

/**
 * Files of a download that never finished: they take disk space, so the
 * reader can delete them. Checked again whenever the engine's state changes
 * (a download stopped or failed) and after files were deleted.
 */
function useLeftoverFiles(model: LocalModelId, check: boolean, status: unknown) {
  const [found, setFound] = useState<{ bytes: number } | null>(null);
  const [checks, setChecks] = useState(0);
  useEffect(() => onLocalModelRemoved(() => setChecks((n) => n + 1)), []);
  useEffect(() => {
    if (!check || typeof caches === 'undefined') {
      setFound(null);
      return;
    }
    let active = true;
    cachedModelFiles(model)
      .then(({ files, bytes }) => active && setFound(files > 0 ? { bytes } : null))
      .catch(() => active && setFound(null));
    return () => {
      active = false;
    };
  }, [model, check, status, checks]);
  if (!found) return null;
  return {
    bytes: found.bytes,
    remove: () => removeLocalModel(model),
  };
}

function LocalError({ message }: { message: string }) {
  return (
    <div className="notice error-notice" role="alert">
      <p>{message}</p>
    </div>
  );
}
