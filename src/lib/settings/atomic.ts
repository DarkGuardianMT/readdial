// Read–change–write of one stored value, one at a time. Every side panel (one
// per window) and the eval page can change the same value; without a lock,
// two changes made at nearly the same time both read the old value, and the
// second write wipes out the first (review of 2026-12-11).
// Web Locks are shared by all pages of the extension; where they are missing
// (unit tests), a queue in this page keeps the order.

const queues = new Map<string, Promise<unknown>>();

/** Runs `fn` alone for this key: no other atomic change of the same key runs at the same time. */
export function atomically<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
  const run = () => (locks ? (locks.request(`readdial-storage:${key}`, fn) as Promise<T>) : fn());
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(run, run);
  queues.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}
