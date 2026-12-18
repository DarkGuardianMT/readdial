// The background script's side of the hidden page that runs the local model
// (see offscreen-protocol.ts). The page is opened when it is first needed and
// closed once its model was unused for LOCAL_IDLE_MS.

import { browser } from 'wxt/browser';
import type { Block } from '../extract/paragraphs';
import { ProviderError, type ChatProvider } from '../providers/types';
import type { HelpLanguage } from '../settings/schema';
import { getLocalModel, type LocalModelId } from './models';
import { OFFSCREEN_TARGET, type OffscreenAnswer, type OffscreenRequest } from './offscreen-protocol';

const PAGE = 'offscreen.html';

let opening: Promise<void> | null = null;

async function ensureOpen(): Promise<void> {
  const open = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length > 0) return;
  // Two requests at once must not open it twice: Chrome allows only one.
  opening ??= browser.offscreen
    .createDocument({
      url: PAGE,
      reasons: ['WORKERS', 'DOM_PARSER'],
      justification: 'Runs the local model, and reads an article, while the side panel is closed.',
    })
    .finally(() => {
      opening = null;
    });
  await opening;
}

type Body = OffscreenRequest extends infer R ? (R extends unknown ? Omit<R, 'target'> : never) : never;

async function send(body: Body): Promise<OffscreenAnswer> {
  await ensureOpen();
  const answer = (await browser.runtime.sendMessage({ target: OFFSCREEN_TARGET, ...body })) as OffscreenAnswer | undefined;
  if (!answer) throw new ProviderError('unavailable', 'The local model did not answer.');
  if (!answer.ok) throw new ProviderError(answer.kind, answer.message);
  return answer;
}

/** Starts loading the model, if it is on this device, so the first request does not wait for it. */
export async function warmLocalModel(model: LocalModelId, language: HelpLanguage): Promise<void> {
  await send({ type: 'warm', model, language });
}

/** The local model, behind the same interface as the cloud. */
export function createOffscreenProvider(model: LocalModelId, language: HelpLanguage): ChatProvider {
  return {
    id: 'webllm',
    label: `${getLocalModel(model).label} on this device`,
    sendsTextOffDevice: false,
    async chat(messages, options = {}) {
      const { signal, onText: _onText, ...rest } = options;
      if (signal?.aborted) throw new ProviderError('aborted', 'Cancelled.');
      const id = crypto.randomUUID();
      const onAbort = () => void send({ type: 'abort', id }).catch(() => {});
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const answer = await send({ type: 'chat', id, model, language, messages, options: rest });
        if (!('result' in answer)) throw new ProviderError('bad-response', 'The local model gave no answer.');
        return answer.result;
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    },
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

/** Closes the hidden page; its model is unloaded already (see OFFSCREEN_IDLE). */
export async function closeOffscreen(): Promise<void> {
  const open = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length > 0) await browser.offscreen.closeDocument().catch(() => {});
}
