// The hidden page's side of the local model without the side panel (see
// offscreen-protocol.ts). It keeps one engine, answers the background
// script's requests, and unloads the model after LOCAL_IDLE_MS without use,
// so the graphics memory is not held while nobody reads.

import { browser } from 'wxt/browser';
import { isListPage } from '../extract/auto-read';
import { cleanBlocks } from '../extract/paragraphs';
import { htmlToBlocks } from '../extract/read-page';
import { setUiLanguage } from '../i18n';
import { ProviderError } from '../providers/types';
import { chromeTranslatorApi, openTranslator, type Translator } from '../translate/chrome-translator';
import { LocalEngine, type WorkerLike } from './engine';
import { claimGpuForSmallWindow } from './gpu-lock';
import { isLocalModelId } from './models';
import { LOCAL_IDLE_MS, OFFSCREEN_IDLE, isOffscreenRequest, type OffscreenAnswer, type OffscreenRequest } from './offscreen-protocol';

export function hostOffscreen(): void {
  const engine = new LocalEngine({
    createWorker: () =>
      new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
    // Several side panels and this page share the graphics card: one model at a time.
    claimGpu: claimGpuForSmallWindow,
  });

  /** Chrome's translators, one per language pair, kept open: opening one takes long, translating is quick. */
  const translators = new Map<string, Promise<Translator>>();

  /** Requests on their way, by id, to cancel them. */
  const requests = new Map<string, AbortController>();
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** A side panel took the model: nothing more starts here, and the background script closes this page. */
  let released = false;

  /** The model stays loaded until it was unused for LOCAL_IDLE_MS. */
  function unloadLater() {
    clearTimeout(idle);
    if (requests.size > 0) return;
    idle = setTimeout(() => {
      engine.stop();
      void browser.runtime.sendMessage({ type: OFFSCREEN_IDLE }).catch(() => {});
    }, LOCAL_IDLE_MS);
  }

  // A side panel that takes the model over, or a model removed in Settings, ends it here too
  // (the same channel as src/lib/local/local-engine.ts).
  const channel = new BroadcastChannel('readdial-local-model');
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const message = data as { removing?: unknown; takeOver?: unknown; releaseSmallWindow?: unknown } | null;
    if (message?.releaseSmallWindow === true) {
      // A side panel opened and wants the model: it goes there, with no question to the reader.
      released = true;
      clearTimeout(idle);
      engine.stop();
      void browser.runtime.sendMessage({ type: OFFSCREEN_IDLE }).catch(() => {});
      return;
    }
    const status = engine.getStatus();
    if (status.kind === 'idle') return;
    if (message?.takeOver === true || (isLocalModelId(message?.removing) && status.model === message.removing)) {
      engine.stop();
    }
  });

  async function answer(request: OffscreenRequest): Promise<OffscreenAnswer> {
    switch (request.type) {
      case 'warm':
        setUiLanguage(request.language);
        if (released) return { ok: true };
        unloadLater();
        // Fails quietly: a request that comes later shows the reason.
        await engine.prepare(request.model).catch(() => {});
        return { ok: true };
      case 'chat': {
        setUiLanguage(request.language);
        if (released) throw new ProviderError('elsewhere', '');
        clearTimeout(idle);
        const controller = new AbortController();
        requests.set(request.id, controller);
        try {
          const result = await engine.chat(request.model, request.messages, { ...request.options, signal: controller.signal });
          return { ok: true, result };
        } finally {
          requests.delete(request.id);
          unloadLater();
        }
      }
      case 'abort':
        requests.get(request.id)?.abort();
        return { ok: true };
      case 'blocks': {
        const blocks = cleanBlocks(htmlToBlocks(request.html));
        const list = isListPage(new DOMParser().parseFromString(request.html, 'text/html').body);
        return { ok: true, blocks, list };
      }
      case 'translate': {
        const api = chromeTranslatorApi();
        if (!api) throw new ProviderError('unavailable', 'Chrome has no Translator here.');
        const pair = `${request.from}>${request.to}`;
        let opening = translators.get(pair);
        if (!opening) {
          opening = openTranslator(api, { from: request.from, to: request.to });
          translators.set(pair, opening);
          // Not downloaded yet, for example: a later click tries again.
          opening.catch(() => translators.delete(pair));
        }
        const text = (await (await opening).translate(request.text)).trim();
        if (!text) throw new ProviderError('bad-response', 'Empty translation.');
        return { ok: true, text };
      }
    }
  }

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse: (answer: OffscreenAnswer) => void) => {
    if (!isOffscreenRequest(message)) return undefined;
    answer(message).then(sendResponse, (error: unknown) =>
      sendResponse(
        error instanceof ProviderError
          ? { ok: false, kind: error.kind, message: error.message }
          : { ok: false, kind: 'unavailable', message: error instanceof Error ? error.message : String(error) },
      ),
    );
    return true; // The answer comes later.
  });
}
