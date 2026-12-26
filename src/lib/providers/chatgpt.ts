// The reader's own ChatGPT plan, through OpenAI's Responses API. Requests count
// against the plan's usage limit; there is no key and no cost per request.
// https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
// Pure module: the access token comes from the caller (chatgpt-session.ts), so
// it never appears in a setting, a log line or an error message here.

import { uiText } from '../i18n';
import { CHATGPT_MODEL } from './chatgpt-model';
import { errorKindForStatus } from './openai-compatible';
import {
  ProviderError,
  type ChatMessage,
  type ChatOptions,
  type ChatProvider,
  type ChatResult,
  type ProviderErrorKind,
} from './types';

export const OPENAI_API_URL = 'https://api.openai.com/v1';

const DEFAULT_TIMEOUT_MS = 60_000;
/** The plan refuses a token limit, so an answer that runs on is cut off here. Generous: a token is about 4 characters. */
const CHARS_PER_TOKEN = 6;

export interface ChatGptConfig {
  /** A token that is still valid. `refused`: the one OpenAI just refused, so another one is needed. */
  getToken: (refused?: string) => Promise<string>;
  model?: string;
  timeoutMs?: number;
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof fetch;
}

export function createChatGptProvider(config: ChatGptConfig): ChatProvider {
  const fetchFn: typeof fetch = config.fetch ?? ((input, init) => fetch(input, init));
  const model = config.model ?? CHATGPT_MODEL;

  return {
    id: 'chatgpt',
    label: 'OpenAI',
    sendsTextOffDevice: true,
    paidByPlan: true,

    async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
      const timeout = AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      const body = JSON.stringify(requestBody(model, messages, options));
      const maxChars = options.maxTokens === undefined ? Infinity : options.maxTokens * CHARS_PER_TOKEN;

      const post = async (token: string): Promise<Response> => {
        // Renewing the token can take a moment; the reader may have stopped, or
        // forgotten the site, meanwhile.
        signal.throwIfAborted();
        const leave = options.leave ?? ((request) => request());
        return leave(() => fetchFn(`${OPENAI_API_URL}/responses`, {
          method: 'POST',
          // Only the token says who asks; no cookies of a signed-in OpenAI page.
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body,
          signal,
        }));
      };

      try {
        const token = await config.getToken();
        let response = await post(token);
        // The token can be withdrawn before its time is up: one try with a new one.
        if (response.status === 401) response = await post(await config.getToken(token));
        if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
        if (!response.body) throw new ProviderError('bad-response', uiText().details.unreadable);
        return await readAnswer(response.body, model, maxChars, options.onText);
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        if (options.signal?.aborted) throw new ProviderError('aborted', uiText().details.cancelled);
        if (timeout.aborted) throw new ProviderError('timeout', uiText().details.tookTooLong);
        // The reader's yes was gone (see leave): nothing was sent.
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        throw new ProviderError('network', uiText().details.couldNotReach('OpenAI'));
      }
    },
  };
}

/** The plan refuses temperature and max_output_tokens, so those options are left out. */
function requestBody(model: string, messages: ChatMessage[], options: ChatOptions): Record<string, unknown> {
  const system = messages.filter((message) => message.role === 'system').map((message) => message.content);
  return {
    model,
    instructions: system.join('\n\n'),
    input: messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        type: 'message',
        role: message.role,
        content: [{ type: message.role === 'assistant' ? 'output_text' : 'input_text', text: message.content }],
      })),
    reasoning: { effort: 'none' },
    // OpenAI does not keep the text as a stored response.
    store: false,
    stream: true,
    ...(options.jsonSchema && {
      text: { format: { type: 'json_schema', name: 'answer', strict: true, schema: strictSchema(options.jsonSchema) } },
    }),
  };
}

/** Only response.completed is an answer; anything before it may still fail. */
async function readAnswer(
  body: ReadableStream<Uint8Array>,
  model: string,
  maxChars: number,
  onText?: (text: string) => void,
): Promise<ChatResult> {
  let text = '';
  for await (const event of readEvents(body)) {
    switch (event.type) {
      case 'response.output_text.delta':
        if (typeof event.delta !== 'string') break;
        text += event.delta;
        // Leaving the loop closes the connection. The caller treats "length" as cut off.
        if (text.length > maxChars) return { text: text.trim(), model, finishReason: 'length' };
        onText?.(text);
        break;
      case 'response.completed': {
        const done = isRecord(event.response) ? event.response : {};
        const usage = isRecord(done.usage) ? done.usage : {};
        return {
          text: text.trim(),
          model: typeof done.model === 'string' ? done.model : model,
          usage: { inputTokens: count(usage.input_tokens), outputTokens: count(usage.output_tokens) },
          finishReason: 'stop',
        };
      }
      case 'response.incomplete':
        return { text: text.trim(), model, finishReason: 'length' };
      case 'response.failed':
      case 'error': {
        const failed = isRecord(event.response) ? event.response.error : undefined;
        throw errorFrom(undefined, { error: failed ?? event.error ?? event });
      }
    }
  }
  throw new ProviderError('network', uiText().details.couldNotReach('OpenAI'));
}

/** Server-sent events: blocks of "data:" lines with an empty line between them. */
export async function* readEvents(stream: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? `${decoder.decode()}\n\n` : decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (data === '' || data === '[DONE]') continue;
        let event: unknown;
        try {
          event = JSON.parse(data);
        } catch {
          throw new ProviderError('bad-response', uiText().details.unreadable);
        }
        if (isRecord(event)) yield event;
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** OpenAI's strict JSON schemas have to close every object. */
export function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (!isRecord(schema)) return schema;
  const copy = Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, strictSchema(value)]));
  return schema.type === 'object' ? { ...copy, additionalProperties: false } : copy;
}

/** https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery */
const KINDS: Record<string, ProviderErrorKind> = {
  subscription_sharing_usage_limit_exceeded: 'plan-limit',
  subscription_sharing_user_not_eligible: 'plan-refused',
  chatpass_v2_scope_not_authorized: 'sign-in',
  chatpass_v2_invalid_authorization_context: 'sign-in',
  subscription_sharing_invalid_user: 'sign-in',
  subscription_sharing_usage_unavailable: 'unavailable',
  subscription_sharing_user_unavailable: 'unavailable',
  subscription_sharing_unsupported_capability: 'bad-request',
  subscription_sharing_route_not_supported: 'bad-request',
};

function errorFrom(status: number | undefined, json: unknown): ProviderError {
  const error = isRecord(json) && isRecord(json.error) ? json.error : {};
  const code = [error.code, error.type].find((value) => typeof value === 'string' && Object.hasOwn(KINDS, value)) as string | undefined;
  const kind = code ? (KINDS[code] as ProviderErrorKind) : status === undefined ? 'unavailable' : status === 401 ? 'sign-in' : errorKindForStatus(status);
  // What the plan errors mean is said in our own words; OpenAI's sentence helps only with the rest.
  const own = kind === 'plan-limit' || kind === 'plan-refused' || kind === 'sign-in';
  const said = typeof error.message === 'string' && error.message !== '' ? error.message : status ? `HTTP ${status}` : '';
  return new ProviderError(kind, own ? uiText().errors[kind] : said, status);
}

const count = (value: unknown): number => (typeof value === 'number' ? value : 0);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
