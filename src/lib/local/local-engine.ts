// The one local engine of this side panel, and the model files it leaves in
// the browser's cache.

import { markLocalModel } from '../settings/storage';
import { LocalEngine, type WorkerLike } from './engine';
import { getLocalModel, type LocalModelId } from './models';

export const localEngine = new LocalEngine({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
  onLoaded: (model) => void markLocalModel(model, true),
  onMissing: (model) => void markLocalModel(model, false),
});

/** Deletes a model's files, also those of a download that never finished. */
export async function removeLocalModel(model: LocalModelId): Promise<void> {
  const status = localEngine.getStatus();
  if (status.kind !== 'idle' && status.model === model) localEngine.stop();
  await markLocalModel(model, false);
  const { weightsUrl } = getLocalModel(model);
  for (const name of await caches.keys()) {
    if (!name.startsWith('webllm/')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (request.url.startsWith(weightsUrl)) await cache.delete(request);
    }
  }
}
