// The hidden page's side of the local model (see offscreen-protocol.ts). It
// keeps the one engine every part of ReadDial uses: the small window's
// background script and all side panels. The model stays loaded while a side
// panel is in front, and otherwise until it was unused for LOCAL_IDLE_MS, so the
// graphics memory is not held while nobody reads.

import { browser } from 'wxt/browser';
import { isListPage } from '../extract/auto-read';
import { cleanBlocks } from '../extract/paragraphs';
import { htmlToBlocks } from '../extract/read-page';
import { setUiLanguage, uiText } from '../i18n';
import { ProviderError } from '../providers/types';
import { chromeTranslatorApi, openTranslator, type Translator } from '../translate/chrome-translator';
import { LocalEngine, type WorkerLike } from './engine';
import { claimGpuForSmallWindow } from './gpu-lock';
import { isLocalModelId } from './models';
import {
  LOCAL_IDLE_MS,
  MAKE_ROOM,
  MODEL_STATUS_CHANNEL,
  OFFSCREEN_IDLE,
  PANEL_FRONT_LOCK_PREFIX,
  PANEL_LOCK_PREFIX,
  isOffscreenRequest,
  toSharedStatus,
  type OffscreenAnswer,
  type OffscreenRequest,
  type SharedStatus,
} from './offscreen-protocol';

export type ModelHostEngine = Pick<LocalEngine, 'getStatus' | 'subscribe' | 'prepare' | 'download' | 'stop' | 'chat'>;

export interface ModelHostOptions {
  engine: ModelHostEngine;
  /** Whether a side panel is in front now: then the model stays loaded. */
  panelInFront: () => Promise<boolean>;
  /** Settles once the side panel with this id is closed. */
  whenPanelGone: (owner: string) => Promise<void>;
  /** Tells everyone listening what the model does now. */
  broadcast: (status: SharedStatus) => void;
  /** The model was unused for long enough and is unloaded: the page may close. */
  onUnloaded: () => void;
  idleMs?: number;
}

/** The model's requests: the part of the hidden page that is unit-tested. */
export type ModelRequest = Extract<OffscreenRequest, { type: 'warm' | 'chat' | 'abort' | 'status' | 'download' | 'stop' | 'remove' }>;

/** Cancelled requests that had not arrived yet, remembered so that they do not start later. */
const MAX_EARLY_ABORTS = 100;

export class ModelHost {
  /** Requests on their way, by id, to cancel them. */
  private requests = new Map<string, { controller: AbortController; owner?: string }>();
  private earlyAborts = new Set<string>();
  private watchedPanels = new Set<string>();
  private idle: ReturnType<typeof setTimeout> | undefined;
  /** Goes up with every use, so checkIdle sees one that came while it waited. */
  private uses = 0;
  private readonly idleMs: number;

  constructor(private readonly options: ModelHostOptions) {
    this.idleMs = options.idleMs ?? LOCAL_IDLE_MS;
    const { engine } = options;
    engine.subscribe(() => options.broadcast(toSharedStatus(engine.getStatus())));
  }

  /** Every use starts the idle time again; when it ends, the model is unloaded unless something still needs it. */
  private useNow(): void {
    this.uses++;
    clearTimeout(this.idle);
    this.idle = setTimeout(() => void this.checkIdle(), this.idleMs);
  }

  private async checkIdle(): Promise<void> {
    const kind = this.options.engine.getStatus().kind;
    const working = this.requests.size > 0 || kind === 'downloading' || kind === 'loading' || kind === 'preparing';
    const uses = this.uses;
    // A side panel in front keeps the model: the reader is reading there.
    if (working || (await this.options.panelInFront().catch(() => false))) {
      this.useNow();
      return;
    }
    // Used again while it asked about the panels: that use started the idle time again.
    if (uses !== this.uses) return;
    this.options.engine.stop();
    this.options.onUnloaded();
  }

  /** Stops a side panel's requests once it is closed: nobody waits for their answers any more. */
  private watchPanel(owner: string): void {
    if (this.watchedPanels.has(owner)) return;
    this.watchedPanels.add(owner);
    void this.options.whenPanelGone(owner).then(() => {
      this.watchedPanels.delete(owner);
      for (const request of this.requests.values()) if (request.owner === owner) request.controller.abort();
    });
  }

  /** Stops the model, if it is this one or any; from another tab of ReadDial (BroadcastChannel). */
  stopIfUsing(model?: string): void {
    const status = this.options.engine.getStatus();
    if (status.kind === 'idle') return;
    if (model === undefined || status.model === model) this.options.engine.stop();
  }

  async answer(request: ModelRequest): Promise<OffscreenAnswer> {
    const { engine } = this.options;
    switch (request.type) {
      case 'warm':
        setUiLanguage(request.language);
        this.useNow();
        // Fails here quietly: the status tells the small window why.
        await engine.prepare(request.model).catch(() => {});
        return { ok: true };
      case 'chat': {
        setUiLanguage(request.language);
        if (this.earlyAborts.delete(request.id)) throw new ProviderError('aborted', uiText().details.cancelled);
        this.useNow();
        const controller = new AbortController();
        this.requests.set(request.id, { controller, owner: request.owner });
        if (request.owner !== undefined) this.watchPanel(request.owner);
        try {
          const result = await engine.chat(request.model, request.messages, { ...request.options, signal: controller.signal });
          return { ok: true, result };
        } finally {
          this.requests.delete(request.id);
          this.useNow();
        }
      }
      case 'abort': {
        const running = this.requests.get(request.id);
        if (running) running.controller.abort();
        else {
          // The cancel overtook its request: that one ends as soon as it arrives.
          this.earlyAborts.add(request.id);
          if (this.earlyAborts.size > MAX_EARLY_ABORTS) this.earlyAborts.delete(this.earlyAborts.values().next().value as string);
        }
        return { ok: true };
      }
      case 'status':
        return { ok: true, status: toSharedStatus(engine.getStatus()) };
      case 'download':
        setUiLanguage(request.language);
        this.useNow();
        try {
          await engine.download(request.model, { takeOver: request.takeOver });
        } finally {
          this.useNow();
        }
        return { ok: true };
      case 'stop':
        setUiLanguage(request.language);
        engine.stop();
        this.useNow();
        return { ok: true };
      case 'remove':
        this.stopIfUsing(request.model);
        return { ok: true };
    }
  }
}

function isModelRequest(request: OffscreenRequest): request is ModelRequest {
  return request.type !== 'blocks' && request.type !== 'translate';
}

export function hostOffscreen(): void {
  const engine = new LocalEngine({
    createWorker: () =>
      new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'readdial-local-model' }) as WorkerLike,
    // The eval page has its own engine: one model on the graphics card at a time.
    claimGpu: claimGpuForSmallWindow,
    makeRoom: async () => {
      // No answer counts as no: two models on the card can freeze the computer.
      const empty: unknown = await browser.runtime.sendMessage({ type: MAKE_ROOM }).catch(() => false);
      if (empty !== true) throw new ProviderError('device', uiText().details.ollamaKeepsModel);
    },
  });
  const status = new BroadcastChannel(MODEL_STATUS_CHANNEL);
  const locks = navigator.locks;
  const host = new ModelHost({
    engine,
    panelInFront: async () => {
      const { held = [] } = await locks.query();
      return held.some((lock) => lock.name?.startsWith(PANEL_FRONT_LOCK_PREFIX));
    },
    // Granted only once the panel let go of it, that is, when it was closed.
    whenPanelGone: (owner) => locks.request(`${PANEL_LOCK_PREFIX}${owner}`, () => undefined).then(() => undefined),
    broadcast: (shared) => status.postMessage({ status: shared }),
    onUnloaded: () => void browser.runtime.sendMessage({ type: OFFSCREEN_IDLE }).catch(() => {}),
  });

  /** Chrome's translators, one per language pair, kept open: opening one takes long, translating is quick. */
  const translators = new Map<string, Promise<Translator>>();

  // A model removed in Settings, or the eval page that wants the graphics card,
  // ends it here too (the same channel as src/lib/local/local-engine.ts).
  const channel = new BroadcastChannel('readdial-local-model');
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const message = data as { removing?: unknown; releaseHiddenPage?: unknown } | null;
    if (message?.releaseHiddenPage === true) host.stopIfUsing();
    else if (isLocalModelId(message?.removing)) host.stopIfUsing(message.removing);
  });

  async function answer(request: OffscreenRequest): Promise<OffscreenAnswer> {
    if (isModelRequest(request)) return host.answer(request);
    switch (request.type) {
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
