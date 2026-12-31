// Ollama: a program on the reader's own computer that runs models, for readers
// who already use it or do not want to download a model into Chrome.
//
// It uses Ollama's own API (/api/chat) instead of the OpenAI-compatible one,
// because only that one can set the size of the context.
//
// Ollama also offers cloud models under names that look like local ones.
// Text sent to those leaves the computer, so they are never listed here, and
// every request first checks that its model is a local one.
//
// Errors with a kind of their own: "ollama-off" (it is not running),
// "ollama-blocked" (it refuses this extension, see ollamaAllowCommand) and
// "ollama-model" (the model is not on this computer).

import { stripThinking } from '../local/text';
import { createTurns, type Turns } from './turns';
import { errorKindForStatus } from './openai-compatible';
import { ProviderError, type ChatMessage, type ChatOptions, type ChatProvider, type ChatResult } from './types';
import { uiText } from '../i18n';

/** An address of this computer only. "localhost" can mean another address (IPv6) that Ollama does not listen on. */
export const OLLAMA_URL = 'http://127.0.0.1:11434';
/** What Chrome is asked for before the first request. */
export const OLLAMA_PERMISSION = 'http://127.0.0.1/*';

/** Text and answer together, in tokens; the same as the model in Chrome. */
const CONTEXT_TOKENS = 4096;
/** The first word can wait for the model to load from disk. */
const FIRST_SILENCE_MS = 5 * 60_000;
const SILENCE_MS = 2 * 60_000;
const LIST_TIMEOUT_MS = 10_000;

export interface OllamaModel {
  /** As Ollama names it, for example "qwen3.5:4b". */
  name: string;
  /** Size on disk. */
  sizeBytes: number;
}

export type OllamaState =
  | { kind: 'not-running' }
  /** It answers, but not to browser extensions it was not told about. */
  | { kind: 'blocked' }
  /** Without models when none of them can be used here. */
  | { kind: 'connected'; models: OllamaModel[] };

type Fetch = typeof fetch;
const browserFetch: Fetch = (input, init) => fetch(input, init);

/** The models on this computer that can write text, without Ollama's cloud models. */
export async function listOllamaModels(fetchFn: Fetch = browserFetch, signal?: AbortSignal): Promise<OllamaModel[]> {
  const timeout = AbortSignal.timeout(LIST_TIMEOUT_MS);
  let response: Response;
  let json: unknown;
  try {
    response = await fetchFn(`${OLLAMA_URL}/api/tags`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    json = parseJson(await response.text());
  } catch {
    throw new ProviderError(signal?.aborted ? 'aborted' : 'ollama-off', '');
  }
  if (!response.ok) throw errorFrom(response.status, json);
  if (!isRecord(json) || !Array.isArray(json.models)) throw new ProviderError('bad-response', '');
  return json.models.flatMap((entry: unknown) => {
    const name = isRecord(entry) ? entry.name : undefined;
    if (!isRecord(entry) || typeof name !== 'string' || name === '') return [];
    if (isCloudModel(entry) || !writesText(entry)) return [];
    return [{ name, sizeBytes: typeof entry.size === 'number' ? entry.size : 0 }];
  });
}

function isCloudModel(entry: Record<string, unknown>): boolean {
  return Boolean(entry.remote_host) || Boolean(entry.remote_model) || hasCloudName(String(entry.name));
}

/** "gemma4:cloud", "gpt-oss:120b-cloud". */
function hasCloudName(name: string): boolean {
  return /[:-]cloud$/i.test(name.trim());
}

/** Models that only turn text into numbers for searching cannot answer. Older versions do not say. */
function writesText(entry: Record<string, unknown>): boolean {
  return !Array.isArray(entry.capabilities) || entry.capabilities.includes('completion');
}

/**
 * Whether Ollama runs and answers this extension. Chrome leaves the extension's
 * address out of a GET request, so the list of models can arrive while every
 * question would be refused; a POST request shows that. This one asks about no
 * model, which costs nothing: Ollama refuses it with another error.
 */
export async function checkOllama(fetchFn: Fetch = browserFetch): Promise<OllamaState> {
  try {
    const models = await listOllamaModels(fetchFn);
    const probe = await fetchFn(`${OLLAMA_URL}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    });
    return probe.status === 403 ? { kind: 'blocked' } : { kind: 'connected', models };
  } catch (error) {
    return { kind: error instanceof ProviderError && error.kind === 'ollama-blocked' ? 'blocked' : 'not-running' };
  }
}

/**
 * The command that makes Ollama accept this extension, and only this one; it
 * works after Ollama is restarted. Null where one command does not do it
 * (Linux runs Ollama as a service with settings of its own).
 * `extensionUrl` is browser.runtime.getURL('').
 */
export function ollamaAllowCommand(os: string, extensionUrl: string): string | null {
  const origin = extensionUrl.replace(/\/+$/, '');
  if (os === 'win') return `setx OLLAMA_ORIGINS "${origin}"`;
  if (os === 'mac') return `launchctl setenv OLLAMA_ORIGINS "${origin}"`;
  return null;
}

/**
 * Takes a model out of memory and waits until it is gone. Without this, Ollama
 * keeps it for some minutes after an answer. False when the model is still there,
 * or when Ollama does not say; a closed Ollama has nothing in memory.
 */
export async function unloadOllamaModel(model: string, fetchFn: Fetch = browserFetch): Promise<boolean> {
  try {
    await fetchFn(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    });
    for (let round = 0; round < 20; round++) {
      const response = await fetchFn(`${OLLAMA_URL}/api/ps`, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
      const json = parseJson(await response.text());
      if (!response.ok || !isRecord(json) || !Array.isArray(json.models)) return false;
      if (!json.models.some((entry: unknown) => isRecord(entry) && entry.name === model)) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  } catch (error) {
    // No connection: Ollama is closed. Too slow to answer: it runs, and may still have the model.
    return !(error instanceof DOMException && error.name === 'TimeoutError');
  }
}

/** Shared by every provider in this window: Ollama answers one request at a time on most computers. */
const sharedTurns = createTurns();

export interface OllamaOptions {
  model: string;
  fetch?: Fetch;
  turns?: Turns;
  /** Runs a request once the model in Chrome is off the graphics card (local/one-model.ts). */
  holdCard?: <T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>) => Promise<T>;
}

export function createOllamaProvider(options: OllamaOptions): ChatProvider {
  const holdCard = options.holdCard ?? ((signal, work) => work(signal));
  const fetchFn = options.fetch ?? browserFetch;
  const turns = options.turns ?? sharedTurns;
  return {
    id: 'ollama',
    label: `Ollama (${options.model})`,
    sendsTextOffDevice: false,
    chat: (messages, chatOptions = {}) =>
      turns.run(chatOptions.priority ?? 'user', chatOptions.signal, (signal) =>
        holdCard(signal, (until) => ask(options.model, messages, chatOptions, until, fetchFn)),
      ),
  };
}

async function ask(
  model: string,
  messages: ChatMessage[],
  options: ChatOptions,
  signal: AbortSignal,
  fetchFn: Fetch,
): Promise<ChatResult> {
  // Asked every time: the same name can become a cloud model, or be removed, at any moment.
  const known = await listOllamaModels(fetchFn, signal);
  if (!known.some(({ name }) => name === model)) throw new ProviderError('ollama-model', '');

  const silence = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => silence.abort(), ms);
  };
  /** Why the connection ended early. */
  const stopped = (): ProviderError => {
    if (signal.aborted) return new ProviderError('aborted', uiText().details.cancelled);
    if (silence.signal.aborted) return new ProviderError('timeout', uiText().details.tookTooLong);
    return new ProviderError('ollama-off', '');
  };

  wait(FIRST_SILENCE_MS);
  try {
    let response: Response;
    try {
      response = await fetchFn(`${OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          think: false,
          // An error instead of an answer to half of the text, when it does not fit.
          truncate: false,
          shift: false,
          ...(options.jsonSchema
            ? { format: options.jsonSchema }
            : options.responseFormat === 'json'
              ? { format: 'json' }
              : {}),
          options: {
            num_ctx: CONTEXT_TOKENS,
            // Not the caller's limit: a model that thinks although it is told not to
            // would spend it before its answer. That one is counted below.
            num_predict: CONTEXT_TOKENS,
            ...(options.temperature !== undefined && { temperature: options.temperature }),
          },
        }),
        signal: AbortSignal.any([signal, silence.signal]),
      });
    } catch {
      throw stopped();
    }

    if (!response.ok) {
      const body = await response.text().catch(() => {
        throw stopped();
      });
      throw errorFrom(response.status, parseJson(body));
    }
    if (!response.body) throw new ProviderError('bad-response', '');

    let text = '';
    /** Pieces of the answer itself, without thinking; Ollama sends about one per token. */
    let answered = 0;
    const lines = readLines(response.body);
    while (true) {
      let next: IteratorResult<string>;
      try {
        next = await lines.next();
      } catch {
        throw stopped();
      }
      // Only the last line says "done"; without it the answer is not complete.
      if (next.done) throw stopped();
      wait(SILENCE_MS);
      const part = parseJson(next.value);
      if (!isRecord(part)) throw new ProviderError('bad-response', '');
      if (part.error !== undefined) throw errorFrom(500, part);
      if (isRecord(part.message) && typeof part.message.content === 'string' && part.message.content !== '') {
        text += part.message.content;
        const shown = stripThinking(text);
        if (shown) {
          answered++;
          if (options.maxTokens !== undefined && answered > options.maxTokens) {
            return result(model, text, { eval_count: answered, done_reason: 'length' });
          }
          options.onText?.(shown);
        }
      }
      if (part.done === true) return result(model, text, part);
    }
  } finally {
    clearTimeout(timer);
    // Ends the request if it is still open (an error half way), so Ollama stops writing.
    silence.abort();
  }
}

function result(model: string, text: string, last: Record<string, unknown>): ChatResult {
  const number = (key: string) => (typeof last[key] === 'number' ? (last[key] as number) : 0);
  const outputTokens = number('eval_count');
  // Ollama counts time in nanoseconds.
  const writing = number('eval_duration') / 1e9;
  return {
    text: stripThinking(text).trim(),
    model,
    usage: { inputTokens: number('prompt_eval_count'), outputTokens, costUsd: 0 },
    ...(typeof last.done_reason === 'string' && { finishReason: last.done_reason }),
    ...(writing > 0 && {
      speed: {
        firstTokenSeconds: (number('load_duration') + number('prompt_eval_duration')) / 1e9,
        tokensPerSecond: outputTokens / writing,
      },
    }),
  };
}

/** The lines of an answer as they arrive; one line can come in several pieces. */
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  while (true) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split('\n');
    rest = done ? '' : (lines.pop() ?? '');
    for (const line of lines) if (line.trim() !== '') yield line;
    if (done) return;
  }
}

function errorFrom(status: number, json: unknown): ProviderError {
  const words = isRecord(json) && typeof json.error === 'string' ? json.error : '';
  if (status === 403) return new ProviderError('ollama-blocked', '', status);
  if (status === 404) return new ProviderError('ollama-model', '', status);
  if (/context (length|size|window)/i.test(words)) {
    // Only this text: the next paragraph may fit, so not "bad-request", which stops them all.
    return new ProviderError('bad-response', uiText().details.tooLongLocal, status);
  }
  if (/memory/i.test(words)) return new ProviderError('device', words, status);
  return new ProviderError(errorKindForStatus(status), words, status);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
