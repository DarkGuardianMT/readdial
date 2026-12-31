// The background script's side of the hidden page that runs the local model
// (see offscreen-protocol.ts). The page is opened when it is first needed and
// closed once its model was unused for LOCAL_IDLE_MS with no side panel in front.

import { browser } from 'wxt/browser';
import type { Block } from '../extract/paragraphs';
import { ProviderError, type ChatProvider } from '../providers/types';
import type { HelpLanguage } from '../settings/schema';
import { getLocalModel, type LocalModelId } from './models';
import { unloadUsedOllamaModels } from './one-model';
import { OFFSCREEN_TARGET, type OffscreenAnswer, type OffscreenBody } from './offscreen-protocol';
import { SharedModel } from './shared-model';

const PAGE = 'offscreen.html';

let opening: Promise<void> | null = null;
let closing: Promise<void> | null = null;

async function isOpen(): Promise<boolean> {
  // Being closed counts as closed: a request sent to it now would be lost.
  await closing;
  return (await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
}

/** Opens the hidden page if it is not open. Side panels ask for this too (OFFSCREEN_OPEN). */
export async function ensureOffscreen(): Promise<void> {
  if (await isOpen()) return;
  // Two requests at once must not open it twice: Chrome allows only one.
  opening ??= browser.offscreen
    .createDocument({
      url: PAGE,
      reasons: ['WORKERS', 'DOM_PARSER'],
      justification: 'Runs the local model for the side panel and the small window, and reads an article.',
    })
    .finally(() => {
      opening = null;
    });
  await opening;
}

async function deliver(body: OffscreenBody): Promise<OffscreenAnswer | undefined> {
  return (await browser.runtime.sendMessage({ target: OFFSCREEN_TARGET, ...body })) as OffscreenAnswer | undefined;
}

async function sendOpen(body: OffscreenBody): Promise<OffscreenAnswer | undefined> {
  await ensureOffscreen();
  try {
    const answer = await deliver(body);
    if (answer !== undefined || (await isOpen())) return answer;
  } catch (error) {
    if (await isOpen()) throw error;
  }
  // The page closed under the request (its model was unused for long): it did nothing with it, so ask once more.
  await ensureOffscreen();
  return deliver(body);
}

async function send(body: OffscreenBody): Promise<OffscreenAnswer> {
  const answer = await sendOpen(body);
  if (!answer) throw new ProviderError('unavailable', 'The local model did not answer.');
  if (!answer.ok) throw new ProviderError(answer.kind, answer.message);
  return answer;
}

/** The hidden page's model, as the background script uses it. */
const model = new SharedModel({
  send: (body, open) =>
    open ? sendOpen(body) : deliver(body).catch(() => undefined),
  makeRoom: unloadUsedOllamaModels,
});

/** Starts loading the model, if it is on this device, so the first request does not wait for it. */
export async function warmLocalModel(id: LocalModelId, language: HelpLanguage): Promise<void> {
  await unloadUsedOllamaModels();
  await send({ type: 'warm', model: id, language });
}

/** The local model, behind the same interface as the cloud. */
export function createOffscreenProvider(id: LocalModelId, language: HelpLanguage): ChatProvider {
  return {
    id: 'webllm',
    label: `${getLocalModel(id).label} on this device`,
    sendsTextOffDevice: false,
    chat: (messages, options) => model.chat(id, messages, options, language),
  };
}

/** An article's paragraphs from its HTML. */
export async function articleBlocks(html: string): Promise<{ blocks: Block[]; list: boolean }> {
  const answer = await send({ type: 'blocks', html });
  if (!('blocks' in answer)) throw new ProviderError('bad-response', 'No paragraphs came back.');
  return { blocks: answer.blocks, list: answer.list };
}

/**
 * Translates a short text with Chrome's Translator in the hidden page. Rejects
 * when Chrome has no Translator or the languages are not downloaded yet: the
 * hidden page never follows a click, and only a click may start a download.
 */
export async function translateText(text: string, from: string, to: string): Promise<string> {
  const answer = await send({ type: 'translate', text, from, to });
  if (!('text' in answer)) throw new ProviderError('bad-response', 'No translation came back.');
  return answer.text;
}

/**
 * Closes the hidden page after it unloaded its model (see OFFSCREEN_IDLE),
 * unless the model was asked for again since. Requests wait until this is done.
 */
export async function closeOffscreen(): Promise<void> {
  if (!(await isOpen())) return;
  closing ??= (async () => {
    const answer = await deliver({ type: 'status' }).catch(() => undefined);
    if (answer?.ok && 'status' in answer && answer.status.kind !== 'idle') return;
    await browser.offscreen.closeDocument().catch(() => {});
  })().finally(() => {
    closing = null;
  });
  await closing;
}
