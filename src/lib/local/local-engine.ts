// The one local engine of this side panel, and the model files it leaves in
// the browser's cache.

import { markLocalModel } from '../settings/storage';
import { LocalEngine, type WorkerLike } from './engine';
import { claimGpu, smallWindowHasGpu } from './gpu-lock';
import type { GpuClaim } from './engine';
import { getLocalModel, isLocalModelId, type LocalModelId } from './models';
import { SpeedLog } from './speed';

/** How fast the local model answered in this panel. */
export const localSpeed = new SpeedLog();

export const localEngine = new LocalEngine({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
  onLoaded: (model) => void markLocalModel(model, true),
  onMissing: (model) => void markLocalModel(model, false),
  onAnswer: (model, speed, outputTokens) => localSpeed.add({ model, outputTokens, ...speed }),
  claimGpu: claimGpuHere,
});

// Every side panel (one per window) has its own engine. A model removed in
// one window must not keep running, or keep downloading, in another.
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('readdial-local-model');
channel?.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
  const message = data as { removing?: unknown; takeOver?: unknown } | null;
  if (isLocalModelId(message?.removing)) stopIfUsing(message.removing);
  // Another window wants the graphics card: free it. Its paragraphs here show Retry.
  const kind = localEngine.getStatus().kind;
  if (message?.takeOver === true && kind !== 'idle' && kind !== 'error') localEngine.stop();
});

/**
 * The graphics card for this panel. When the small window's hidden page has
 * the model, the panel takes it over at once: the reader opened the panel to
 * read here. Another side panel keeps it until the reader moves it (Use … in
 * this window), as before.
 */
async function claimGpuHere(wait: boolean, signal: AbortSignal): Promise<GpuClaim | null> {
  const claim = await claimGpu(wait, signal);
  if (claim || wait || !(await smallWindowHasGpu())) return claim;
  channel?.postMessage({ releaseSmallWindow: true });
  return claimGpu(true, signal);
}

/** Moves the local model to this window: the window that has it lets go, then this one loads it. */
export function moveModelHere(model: LocalModelId): Promise<void> {
  channel?.postMessage({ takeOver: true });
  return localEngine.download(model, { takeOver: true });
}

function stopIfUsing(model: LocalModelId): void {
  const status = localEngine.getStatus();
  if (status.kind !== 'idle' && status.model === model) localEngine.stop();
}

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

/** Calls `listener` after any model's files were deleted in this panel. */
export function onLocalModelRemoved(listener: () => void): () => void {
  removals.addEventListener('removed', listener);
  return () => removals.removeEventListener('removed', listener);
}

/** Deletes a model's files, also those of a download that never finished. */
export async function removeLocalModel(model: LocalModelId): Promise<void> {
  stopIfUsing(model);
  channel?.postMessage({ removing: model });
  await markLocalModel(model, false);
  for await (const { cache, request } of cachedFiles(model)) await cache.delete(request);
  removals.dispatchEvent(new Event('removed'));
}
