import type { GpuClaim } from './engine';

export const GPU_LOCK = 'readdial-local-model-gpu';
// The browser frees graphics memory a moment after the worker ends.
export const RELEASE_DELAY_MS = 1000;

/**
 * One model on the graphics card at a time, across all windows. Every side
 * panel has its own engine; two copies of Qwen3.5 4B do not fit in 6 GB, and
 * on Windows trying froze the computer instead of failing (2026-12-12).
 */
export function claimGpu(wait: boolean, signal: AbortSignal): Promise<GpuClaim | null> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return Promise.resolve({ release: () => Promise.resolve() });
  return new Promise((resolve, reject) => {
    // Web Locks do not accept a signal together with ifAvailable, which never waits anyway.
    const request = locks.request(GPU_LOCK, wait ? { signal } : { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(null);
        return undefined;
      }
      // The lock is held until this promise settles; `request` settles once it is free again.
      return new Promise<void>((free) =>
        resolve({
          release: () => {
            setTimeout(free, RELEASE_DELAY_MS);
            return request.then(() => undefined);
          },
        }),
      );
    });
    request.catch(reject);
  });
}
