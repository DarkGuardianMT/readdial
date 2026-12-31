// The eval page's own local engine (eval/page). Everything else uses the one
// model in the hidden page (see shared-model.ts and panel-model.ts).

import { markLocalModel } from '../settings/storage';
import { LocalEngine, type WorkerLike } from './engine';
import { claimGpu, smallWindowHasGpu } from './gpu-lock';
import type { GpuClaim } from './engine';
import { isLocalModelId, type LocalModelId } from './models';
import { removeModelFiles } from './model-files';
import { emptyOllama } from './one-model';

export const localEngine = new LocalEngine({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
  onLoaded: (model) => void markLocalModel(model, true),
  onMissing: (model) => void markLocalModel(model, false),
  claimGpu: claimGpuHere,
  makeRoom: emptyOllama,
});

// A model removed elsewhere must not keep running here; a side panel that
// moves the model to the hidden page ("Use … in this window") takes the card.
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('readdial-local-model');
channel?.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
  const message = data as { removing?: unknown; takeOver?: unknown } | null;
  if (isLocalModelId(message?.removing)) stopIfUsing(message.removing);
  const kind = localEngine.getStatus().kind;
  if (message?.takeOver === true && kind !== 'idle' && kind !== 'error') localEngine.stop();
});

/**
 * The graphics card for the eval page. When the hidden page has the model,
 * it lets go at once: the eval page is opened on purpose, to measure.
 */
async function claimGpuHere(wait: boolean, signal: AbortSignal): Promise<GpuClaim | null> {
  const claim = await claimGpu(wait, signal);
  if (claim || wait || !(await smallWindowHasGpu())) return claim;
  channel?.postMessage({ releaseHiddenPage: true });
  return claimGpu(true, signal);
}

function stopIfUsing(model: LocalModelId): void {
  const status = localEngine.getStatus();
  if (status.kind !== 'idle' && status.model === model) localEngine.stop();
}

/** Deletes a model's files, also those of a download that never finished. */
export function removeLocalModel(model: LocalModelId): Promise<void> {
  return removeModelFiles(model, async () => stopIfUsing(model));
}
