// Messages between the background script and the hidden page that runs the
// local model while the side panel is closed (src/entrypoints/offscreen).
// Chrome allows one such page per extension; it has no access to
// chrome.storage, so the background script sends it everything it needs.

import type { Block } from '../extract/paragraphs';
import type { HelpLanguage } from '../settings/schema';
import type { ChatMessage, ChatPriority, ChatResult, ProviderErrorKind } from '../providers/types';
import type { LocalModelId } from './models';

export const OFFSCREEN_TARGET = 'readdial-offscreen';

/** The hidden page tells the background script that its model was unused for a while and is unloaded. */
export const OFFSCREEN_IDLE = 'readdial/offscreen-idle';

/** How long the model stays loaded after it was last used (the reader's choice, 18 Dec 2026). */
export const LOCAL_IDLE_MS = 10 * 60_000;

export interface OffscreenChatOptions {
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'json';
  jsonSchema?: Record<string, unknown>;
  priority?: ChatPriority;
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
    }
  | { type: 'abort'; id: string }
  /** Turns an article's HTML into paragraphs: a service worker has no DOMParser. */
  | { type: 'blocks'; html: string }
  /** Chrome's Translator, for word help: a service worker does not have it. Codes such as "nl", "en", "tr". */
  | { type: 'translate'; text: string; from: string; to: string }
);

export type OffscreenAnswer =
  | { ok: true; result: ChatResult }
  | { ok: true; blocks: Block[]; list: boolean }
  | { ok: true; text: string }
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
