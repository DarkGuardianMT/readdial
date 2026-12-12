// The one local engine of this side panel, and the model files it leaves in
// the browser's cache.

import { markLocalModel } from '../settings/storage';
import { LocalEngine, type GpuClaim, type WorkerLike } from './engine';
import { getLocalModel, isLocalModelId, type LocalModelId } from './models';
import { SpeedLog } from './speed';

/** How fast the local model answered in this panel. */
export const localSpeed = new SpeedLog();

const GPU_LOCK = 'readdial-local-model-gpu';
// The browser frees graphics memory a moment after the worker ends.
const RELEASE_DELAY_MS = 1000;

/**
 * One model on the graphics card at a time, across all windows. Every side
 * panel has its own engine; two copies of Qwen3.5 4B do not fit in 6 GB, and
 * on Windows trying froze the computer instead of failing (2026-12-12).
 */
function claimGpu(wait: boolean): Promise<GpuClaim | null> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return Promise.resolve({ release: () => {} });
  return new Promise((resolve, reject) => {
    locks
      .request(GPU_LOCK, { ifAvailable: !wait }, (lock) => {
        if (!lock) {
          resolve(null);
          return undefined;
        }
        // The lock is held until this promise settles.
        return new Promise<void>((free) => resolve({ release: () => setTimeout(free, RELEASE_DELAY_MS) }));
      })
      .catch(reject);
  });
}

export const localEngine = new LocalEngine({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
  onLoaded: (model) => void markLocalModel(model, true),
  onMissing: (model) => void markLocalModel(model, false),
  onAnswer: (model, speed, outputTokens) => localSpeed.add({ model, outputTokens, ...speed }),
  claimGpu,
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
  const { weightsUrl, lib } = getLocalModel(model);
  return url.startsWith(weightsUrl) || url.endsWith(`/model-libs/${lib.file}`);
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
