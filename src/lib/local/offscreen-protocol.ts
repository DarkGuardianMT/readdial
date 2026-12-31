// Messages to the hidden page that runs the local model
// (src/entrypoints/offscreen). It is the model's one home: the small window's
// background script and every side panel use the model loaded there, so moving
// from one to the other does not load it again, and the graphics card never
// holds two copies. Chrome allows one such page per extension; it has no
// access to chrome.storage, so whoever asks sends everything it needs.

import type { Block } from '../extract/paragraphs';
import type { HelpLanguage } from '../settings/schema';
import { ProviderError, type ChatMessage, type ChatPriority, type ChatResult, type ProviderErrorKind } from '../providers/types';
import type { EngineStatus } from './engine';
import type { LocalModelId } from './models';

export const OFFSCREEN_TARGET = 'readdial-offscreen';

/** The hidden page tells the background script that its model was unused for a while and is unloaded. */
export const OFFSCREEN_IDLE = 'readdial/offscreen-idle';

/** A side panel asks the background script to open the hidden page (answered with true once it is open). */
export const OFFSCREEN_OPEN = 'readdial/offscreen-open';

/**
 * The hidden page has the graphics card and is about to load the model: the
 * background script first empties Ollama (one-model.ts), which needs
 * chrome.storage. Answered with true once nothing of it is in memory.
 */
export const MAKE_ROOM = 'readdial/make-room';

/**
 * A side panel started using the model: the small window's work ahead of the
 * reader stops, so the panel's paragraphs do not wait behind it.
 */
export const PANEL_USES_MODEL = 'readdial/panel-uses-model';

/** How long the model stays loaded after it was last used, with no side panel in front (the reader's choice, 18 Dec 2026). */
export const LOCAL_IDLE_MS = 10 * 60_000;

/** The hidden page tells everyone listening what its model is doing (BroadcastChannel). */
export const MODEL_STATUS_CHANNEL = 'readdial-local-model-status';

/**
 * Each open side panel holds a Web Lock with this prefix and its own id. The
 * hidden page stops a panel's requests once its lock is free (the panel was closed).
 */
export const PANEL_LOCK_PREFIX = 'readdial-panel:';

/**
 * A side panel also holds this one while its tab is in front. The hidden page
 * keeps the model loaded while one is held. A panel in a tab the reader left
 * does not count: a forgotten tab must not fill the graphics card for hours.
 */
export const PANEL_FRONT_LOCK_PREFIX = 'readdial-panel-front:';

export interface OffscreenChatOptions {
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'json';
  jsonSchema?: Record<string, unknown>;
  priority?: ChatPriority;
}

/** EngineStatus as it travels in a message: an Error does not survive the trip. */
export type SharedStatus =
  | Exclude<EngineStatus, { kind: 'error' }>
  | { kind: 'error'; model: LocalModelId; error: { kind: ProviderErrorKind; message: string } };

export function toSharedStatus(status: EngineStatus): SharedStatus {
  if (status.kind !== 'error') return status;
  return { kind: 'error', model: status.model, error: { kind: status.error.kind, message: status.error.message } };
}

export function fromSharedStatus(status: SharedStatus): EngineStatus {
  if (status.kind !== 'error') return status;
  return { kind: 'error', model: status.model, error: new ProviderError(status.error.kind, status.error.message) };
}

export type OffscreenRequest = { target: typeof OFFSCREEN_TARGET } & (
  // `language`: the hidden page's error messages follow the reader's language too.
  | { type: 'warm'; model: LocalModelId; language: HelpLanguage }
  | {
      type: 'chat';
      id: string;
      model: LocalModelId;
      language: HelpLanguage;
      messages: ChatMessage[];
      options: OffscreenChatOptions;
      /** The side panel that asks (see PANEL_LOCK_PREFIX); missing for the background script. */
      owner?: string;
    }
  | { type: 'abort'; id: string }
  /** What the model is doing now. */
  | { type: 'status' }
  /** Downloads the model if needed and loads it (Settings); answered when it is ready. */
  | { type: 'download'; model: LocalModelId; language: HelpLanguage; takeOver: boolean }
  /** Stops a download or frees the graphics memory. */
  | { type: 'stop'; language: HelpLanguage }
  /** The model's files are about to be deleted: stop using it. */
  | { type: 'remove'; model: LocalModelId }
  /** Turns an article's HTML into paragraphs: a service worker has no DOMParser. */
  | { type: 'blocks'; html: string }
  /** Chrome's Translator, for word help: a service worker does not have it. Codes such as "nl", "en", "tr". */
  | { type: 'translate'; text: string; from: string; to: string }
);

/** A request without its target, as callers write it. */
export type OffscreenBody = OffscreenRequest extends infer R ? (R extends unknown ? Omit<R, 'target'> : never) : never;

export type OffscreenAnswer =
  | { ok: true; result: ChatResult }
  | { ok: true; blocks: Block[]; list: boolean }
  | { ok: true; text: string }
  | { ok: true; status: SharedStatus }
  | { ok: true }
  | { ok: false; kind: ProviderErrorKind; message: string };

export function isOffscreenRequest(value: unknown): value is OffscreenRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { target?: unknown }).target === OFFSCREEN_TARGET &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}
