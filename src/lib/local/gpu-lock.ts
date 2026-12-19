import type { GpuClaim } from './engine';

export const GPU_LOCK = 'readdial-local-model-gpu';
// The browser frees graphics memory a moment after the worker ends.
export const RELEASE_DELAY_MS = 1000;

/** Held, together with GPU_LOCK, while the hidden page (the model of the side panels and the small window) has the model. */
export const SMALL_WINDOW_LOCK = 'readdial-local-model-small-window';

/**
 * One model on the graphics card at a time. The side panels and the small
 * window share the hidden page's engine, but the eval page has its own; two
 * copies of Qwen3.5 4B do not fit in 6 GB, and on Windows trying froze the
 * computer instead of failing (2026-12-12).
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

/**
 * claimGpu for the hidden page: it also holds SMALL_WINDOW_LOCK, so the eval
 * page that finds the card taken knows who has it and can take the model over
 * without asking (see smallWindowHasGpu).
 */
export async function claimGpuForSmallWindow(wait: boolean, signal: AbortSignal): Promise<GpuClaim | null> {
  const claim = await claimGpu(wait, signal);
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!claim || !locks) return claim;
  let free: () => void = () => {};
  const held = new Promise<void>((resolve) => (free = resolve));
  void locks.request(SMALL_WINDOW_LOCK, () => held);
  // Let go of the mark only once the card is free, so a panel never sees the card taken without it.
  return { release: () => claim.release().finally(free) };
}

/** Whether the hidden page has the model on the graphics card now. */
export async function smallWindowHasGpu(): Promise<boolean> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return false;
  const { held = [] } = await locks.query();
  return held.some((lock) => lock.name === SMALL_WINDOW_LOCK);
}
