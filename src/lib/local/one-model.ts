// One model on the graphics card at a time, also when one is ReadDial's own (in
// the hidden page) and the other runs in Ollama: two do not fit in 6 GB, and on
// Windows trying froze the computer (2026-12-12). The model in Chrome holds
// GPU_LOCK while it is loaded (gpu-lock.ts); a request to Ollama shares that lock,
// so neither starts while the other is there. Ollama keeps its model for some
// minutes after an answer, so ReadDial remembers which ones it used. The model in
// Chrome has them unloaded once it holds the lock and before it loads
// (emptyOllama): only then can no new request to Ollama come in between.

import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { uiLanguage, uiText } from '../i18n';
import { watchSettings } from '../settings/storage';
import { unloadOllamaModel } from '../providers/ollama';
import { ProviderError } from '../providers/types';
import { GPU_LOCK } from './gpu-lock';
import { OFFSCREEN_TARGET, type OffscreenRequest } from './offscreen-protocol';

/** The Ollama models ReadDial asked, until they were unloaded. In memory only, for all of ReadDial's windows. */
const usedItem = storage.defineItem<string[]>('session:ollamaModelsInMemory', { fallback: [] });

/** The model in Chrome gives the card back about a second after it is stopped. */
const WAIT_FOR_CARD_MS = 15_000;

const webLocks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Takes the model in Chrome off the graphics card, and stops its download: that ends with loading it. */
export async function stopBuiltInModel(): Promise<void> {
  const request: OffscreenRequest = { target: OFFSCREEN_TARGET, type: 'stop', language: uiLanguage() };
  // Without a hidden page nobody answers, and no model is loaded.
  await browser.runtime.sendMessage(request).catch(() => undefined);
}

/**
 * Runs a request to Ollama while the model in Chrome is not loaded, after
 * stopping it if it is. The request ends when the reader chooses another
 * provider: it can take minutes, and the model in Chrome would wait for it.
 */
export async function whileBuiltInModelIsOff<T>(
  model: string,
  signal: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const left = new AbortController();
  const unwatch = watchSettings(({ provider }) => provider !== 'ollama' && left.abort());
  try {
    return await holdCard(model, AbortSignal.any([signal, left.signal]), work);
  } finally {
    unwatch();
  }
}

async function holdCard<T>(model: string, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const run = async () => {
    const used = await usedItem.getValue();
    if (!used.includes(model)) await usedItem.setValue([...used, model]);
    return work(signal);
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

/**
 * Takes the models ReadDial used in Ollama out of memory. Only for who holds
 * GPU_LOCK alone. Rejects when one is still there: then nothing else may load.
 */
export async function emptyOllama(): Promise<void> {
  for (const model of await usedItem.getValue()) {
    if (!(await unloadOllamaModel(model))) throw new ProviderError('device', uiText().details.ollamaKeepsModel);
    await usedItem.setValue((await usedItem.getValue()).filter((other) => other !== model));
  }
}

/**
 * The same as soon as the card is free, for when another provider is chosen and
 * before the model in Chrome is asked for. It gives up after a while; the model
 * in Chrome makes sure once more when it has the card (LocalEngineOptions.makeRoom).
 */
export async function unloadUsedOllamaModels(): Promise<void> {
  if ((await usedItem.getValue()).length === 0) return;
  const locks = webLocks();
  // Alone, so after the requests to Ollama that are still ending.
  await (locks ? locks.request(GPU_LOCK, { signal: AbortSignal.timeout(WAIT_FOR_CARD_MS) }, emptyOllama) : emptyOllama()).catch(() => {});
}
