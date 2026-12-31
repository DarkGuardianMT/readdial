// The side panel's local model: the one in the hidden page (see
// offscreen-host.ts), so the model the small window loaded is used as it is,
// and closing the panel does not unload it. Nothing starts until the panel
// first asks for the model's status or an answer: the background script
// imports this module too, through the providers, and must not hold a panel's lock.

import { browser } from 'wxt/browser';
import { panelInFront } from '../panel-tab';
import { markLocalModel } from '../settings/storage';
import { removeModelFiles } from './model-files';
import type { LocalModelId } from './models';
import { unloadUsedOllamaModels } from './one-model';
import {
  MODEL_STATUS_CHANNEL,
  OFFSCREEN_OPEN,
  OFFSCREEN_TARGET,
  PANEL_FRONT_LOCK_PREFIX,
  PANEL_LOCK_PREFIX,
  PANEL_USES_MODEL,
  type OffscreenAnswer,
  type OffscreenBody,
  type SharedStatus,
} from './offscreen-protocol';
import { SharedModel, type ModelTransport } from './shared-model';
import { SpeedLog } from './speed';

/** How fast the local model answered in this panel. */
export const localSpeed = new SpeedLog();

async function sendToPage(body: OffscreenBody): Promise<OffscreenAnswer | undefined> {
  // Only the hidden page answers these; with no hidden page, nobody does.
  return (await browser.runtime.sendMessage({ target: OFFSCREEN_TARGET, ...body }).catch(() => undefined)) as
    | OffscreenAnswer
    | undefined;
}

/** Calls `onStatus` with every status the hidden page tells. */
function listenToStatus(onStatus: (status: SharedStatus) => void): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(MODEL_STATUS_CHANNEL);
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const status = (data as { status?: SharedStatus } | null)?.status;
    if (status && typeof status.kind === 'string') onStatus(status);
  });
}

/** Holds this panel's second lock while its tab is in front (see PANEL_FRONT_LOCK_PREFIX). */
function holdFrontLock(locks: LockManager, id: string): void {
  let release: (() => void) | null = null;
  const update = () => {
    if (panelInFront.get() && !release) {
      const left = new Promise<void>((resolve) => (release = resolve));
      void locks.request(`${PANEL_FRONT_LOCK_PREFIX}${id}`, () => left);
    } else if (!panelInFront.get()) {
      release?.();
      release = null;
    }
  };
  panelInFront.subscribe(update);
  update();
}

let owner: Promise<string> | null = null;

/** This panel's lock, held until it closes (see PANEL_LOCK_PREFIX). */
function holdPanelLock(): Promise<string> {
  owner ??= new Promise<string>((resolve) => {
    const id = crypto.randomUUID();
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) {
      resolve(id);
      return;
    }
    holdFrontLock(locks, id);
    void locks.request(`${PANEL_LOCK_PREFIX}${id}`, () => {
      resolve(id);
      return new Promise<void>(() => {}); // Never let go: Chrome frees it when the panel closes.
    });
  });
  return owner;
}

const transport: ModelTransport = {
  async send(body, open) {
    const answer = await sendToPage(body);
    if (answer !== undefined || !open) return answer;
    // The hidden page is not open: the background script opens it (Chrome allows only one).
    await browser.runtime.sendMessage({ type: OFFSCREEN_OPEN });
    return sendToPage(body);
  },
  listen: listenToStatus,
  owner: holdPanelLock,
  makeRoom: unloadUsedOllamaModels,
  firstUse: () => void browser.runtime.sendMessage({ type: PANEL_USES_MODEL }).catch(() => {}),
};

export const panelModel = new SharedModel(transport, {
  onStatus: (next, previous) => {
    if (next.kind === 'ready' && (previous.kind !== 'ready' || previous.model !== next.model)) {
      void markLocalModel(next.model, true);
    }
    if (next.kind === 'error' && next.error.kind === 'model-missing' && previous.kind !== 'error') {
      void markLocalModel(next.model, false);
    }
  },
  onAnswer: (model, speed, outputTokens) => localSpeed.add({ model, outputTokens, ...speed }),
});

/**
 * The hidden page's model as the small window shows it: only its status. The
 * small window is not a side panel, so it holds no lock and keeps nothing loaded.
 */
export const watchedModel = new SharedModel({ send: (body) => sendToPage(body), listen: listenToStatus });

/**
 * Moves the local model to the hidden page when the eval page has the
 * graphics card: the eval page lets go, then the model loads here.
 */
export function moveModelHere(model: LocalModelId): Promise<void> {
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('readdial-local-model');
  channel?.postMessage({ takeOver: true });
  channel?.close();
  return panelModel.download(model, { takeOver: true });
}

/** Deletes a model's files, also those of a download that never finished. */
export function removeLocalModel(model: LocalModelId): Promise<void> {
  return removeModelFiles(model, () => panelModel.stopIfUsing(model));
}
