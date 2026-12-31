// One model on the graphics card at a time, also when one is ReadDial's own (in
// the hidden page) and the other runs in Ollama: two do not fit in 6 GB, and on
// Windows trying froze the computer (2026-12-12). The model in Chrome holds
// GPU_LOCK while it is loaded (gpu-lock.ts); a request to Ollama shares that lock,
// so neither starts while the other is there. Ollama keeps its model for some
// minutes after an answer, so ReadDial remembers which one it used last and
// has it unloaded before its own model loads.

import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { uiLanguage, uiText } from '../i18n';
import { unloadOllamaModel } from '../providers/ollama';
import { ProviderError } from '../providers/types';
import { GPU_LOCK } from './gpu-lock';
import { OFFSCREEN_TARGET, type OffscreenRequest } from './offscreen-protocol';

/** The Ollama model ReadDial asked last, until it was unloaded. In memory only, for all of ReadDial's windows. */
const usedItem = storage.defineItem<string>('session:ollamaModelInMemory', { fallback: '' });

/** The model in Chrome gives the card back about a second after it is stopped. */
const WAIT_FOR_CARD_MS = 15_000;

const webLocks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Takes the model in Chrome off the graphics card, and stops its download: that ends with loading it. */
export async function stopBuiltInModel(): Promise<void> {
  const request: OffscreenRequest = { target: OFFSCREEN_TARGET, type: 'stop', language: uiLanguage() };
  // Without a hidden page nobody answers, and no model is loaded.
  await browser.runtime.sendMessage(request).catch(() => undefined);
}

/** Runs a request to Ollama while the model in Chrome is not loaded, after stopping it if it is. */
export async function whileBuiltInModelIsOff<T>(model: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const run = async () => {
    await usedItem.setValue(model);
    return work();
  };
  const locks = webLocks();
  if (!locks) return run();

  const taken = Symbol('taken');
  const first = await locks.request(GPU_LOCK, { mode: 'shared', ifAvailable: true }, (lock) => (lock ? run() : taken));
  if (first !== taken) return first as T;

  await stopBuiltInModel();
  let granted = false;
  try {
    return (await locks.request(
      GPU_LOCK,
      { mode: 'shared', signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT_FOR_CARD_MS)]) },
      () => {
        granted = true;
        return run();
      },
    )) as T;
  } catch (error) {
    if (granted) throw error;
    throw signal.aborted
      ? new ProviderError('aborted', uiText().details.cancelled)
      : new ProviderError('elsewhere', '');
  }
}

/** Before the model in Chrome loads: takes the model ReadDial used in Ollama out of memory. */
export async function unloadUsedOllamaModel(): Promise<void> {
  if ((await usedItem.getValue()) === '') return;
  const unload = async () => {
    // Read again: another window may have done it while this one waited.
    const model = await usedItem.getValue();
    if (model === '') return;
    await unloadOllamaModel(model);
    await usedItem.setValue('');
  };
  const locks = webLocks();
  if (!locks) return unload();
  // Alone, so after the requests to Ollama that are still ending.
  await locks.request(GPU_LOCK, { signal: AbortSignal.timeout(WAIT_FOR_CARD_MS) }, unload).catch(() => {});
}
