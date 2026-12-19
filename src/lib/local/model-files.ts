// The model files the local model leaves in the browser's cache.

import { markLocalModel } from '../settings/storage';
import { getLocalModel, type LocalModelId } from './models';

/** Whether a cached file belongs to this model: its weights and configuration, or its compiled library. */
function belongsTo(model: LocalModelId, url: string): boolean {
  // By model name, not file name: a library from an older version of ReadDial counts too.
  return url.startsWith(getLocalModel(model).weightsUrl) || url.includes(`/model-libs/${model.replace(/-MLC$/, '_')}`);
}

async function* cachedFiles(model: LocalModelId): AsyncGenerator<{ cache: Cache; request: Request }> {
  for (const name of await caches.keys()) {
    if (!name.startsWith('webllm/')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (belongsTo(model, request.url)) yield { cache, request };
    }
  }
}

/** What is left of a model in the browser's cache, for example after a download that never finished. */
export async function cachedModelFiles(model: LocalModelId): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  for await (const { cache, request } of cachedFiles(model)) {
    files++;
    const response = await cache.match(request);
    bytes += Number(response?.headers.get('content-length') ?? 0) || 0;
  }
  return { files, bytes };
}

const removals = new EventTarget();

/** Calls `listener` after any model's files were deleted in this page. */
export function onLocalModelRemoved(listener: () => void): () => void {
  removals.addEventListener('removed', listener);
  return () => removals.removeEventListener('removed', listener);
}

/**
 * Deletes a model's files, also those of a download that never finished.
 * `stopUsers` first stops every engine that runs it, so none reads a file that is going away.
 */
export async function removeModelFiles(model: LocalModelId, stopUsers: () => Promise<void>): Promise<void> {
  await stopUsers();
  // Every engine of ReadDial listens here: the hidden page's and the eval page's.
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('readdial-local-model');
  channel?.postMessage({ removing: model });
  channel?.close();
  await markLocalModel(model, false);
  for await (const { cache, request } of cachedFiles(model)) await cache.delete(request);
  removals.dispatchEvent(new Event('removed'));
}
