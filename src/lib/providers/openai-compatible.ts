// A small client for the OpenAI-compatible /chat/completions endpoint.
// OpenRouter, Ollama and LM Studio all speak it, so one ~100-line client is
// enough and we do not need the openai SDK. It uses plain fetch, so the same
// code runs in the side panel and in Node (eval scripts).

import {
  ProviderError,
  type ChatMessage,
  type ChatOptions,
  type ChatProvider,
  type ChatResult,
  type ProviderErrorKind,
  type Usage,
} from './types';
import { uiText } from '../i18n';

export interface OpenAICompatibleConfig {
  id: string;
  label: string;
  /** Base URL without the trailing path, e.g. "https://openrouter.ai/api/v1". */
  baseUrl: string;
  apiKey?: string;
  model: string;
  sendsTextOffDevice: boolean;
  extraHeaders?: Record<string, string>;
  /** Fields this service understands besides the usual ones. */
  extraBody?: Record<string, unknown>;
  /** Give up after this long. Default: 60 seconds. */
  timeoutMs?: number;
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export function createOpenAICompatibleProvider(config: OpenAICompatibleConfig): ChatProvider {
  const fetchFn: typeof fetch = config.fetch ?? ((input, init) => fetch(input, init));

  return {
    id: config.id,
    label: config.label,
    sendsTextOffDevice: config.sendsTextOffDevice,

    async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
      const timeout = AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

      const body: Record<string, unknown> = { model: config.model, messages, ...config.extraBody };
      if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
      if (options.temperature !== undefined) body.temperature = options.temperature;
      // Models without JSON mode ignore this on OpenRouter; the answer is still checked.
      if (options.responseFormat === 'json') body.response_format = { type: 'json_object' };

      /** Why the request ended early: the fetch, or reading its answer, failed. */
      const stopped = (): ProviderError => {
        if (timeout.aborted) return new ProviderError('timeout', uiText().details.tookTooLong);
        if (options.signal?.aborted) return new ProviderError('aborted', uiText().details.cancelled);
        return new ProviderError('network', uiText().details.couldNotReach(config.label));
      };

      let response: Response;
      try {
        response = await fetchFn(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
            ...config.extraHeaders,
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch {
        throw stopped();
      }

      // The answer arrives after the status line, so it can still be cancelled,
      // time out or lose the connection here. That is not an unreadable answer.
      let json: unknown = null;
      try {
        json = parseJson(await response.text());
      } catch {
        if (response.ok || signal.aborted) throw stopped();
      }

      if (!response.ok) throw errorFromResponse(response.status, json);
      // Some errors arrive with HTTP 200 and an "error" object in the body.
      if (isRecord(json) && isRecord(json.error)) {
        const code = typeof json.error.code === 'number' ? json.error.code : 502;
        throw errorFromResponse(code, json);
      }

      return parseCompletion(json, config.model);
    },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseCompletion(json: unknown, requestedModel: string): ChatResult {
  if (!isRecord(json) || !Array.isArray(json.choices) || json.choices.length === 0) {
    throw new ProviderError('bad-response', uiText().details.unreadable);
  }
  const choice = json.choices[0];
  const message = isRecord(choice) ? choice.message : undefined;
  const content = isRecord(message) ? message.content : undefined;
  if (typeof content !== 'string' && content !== null) {
    throw new ProviderError('bad-response', uiText().details.noText);
  }

  const result: ChatResult = {
    text: (content ?? '').trim(),
    model: typeof json.model === 'string' ? json.model : requestedModel,
    usage: parseUsage(json.usage),
  };
  if (isRecord(choice) && typeof choice.finish_reason === 'string') result.finishReason = choice.finish_reason;
  return result;
}

function parseUsage(raw: unknown): Usage | undefined {
  if (!isRecord(raw)) return undefined;
  const usage: Usage = {
    inputTokens: typeof raw.prompt_tokens === 'number' ? raw.prompt_tokens : 0,
    outputTokens: typeof raw.completion_tokens === 'number' ? raw.completion_tokens : 0,
  };
  // OpenRouter reports cost in credits; one credit is one US dollar.
  if (typeof raw.cost === 'number') usage.costUsd = raw.cost;
  return usage;
}

export function errorKindForStatus(status: number): ProviderErrorKind {
  switch (status) {
    case 400:
    case 404:
    case 422:
      return 'bad-request';
    case 401:
      return 'auth';
    case 402:
      return 'credits';
    case 403:
      return 'forbidden';
    case 408:
    case 504:
      return 'timeout';
    case 429:
      return 'rate-limit';
    default:
      return status >= 500 ? 'unavailable' : 'bad-response';
  }
}

function errorFromResponse(status: number, json: unknown): ProviderError {
  const providerMessage =
    isRecord(json) && isRecord(json.error) && typeof json.error.message === 'string'
      ? json.error.message
      : `HTTP ${status}`;
  return new ProviderError(errorKindForStatus(status), providerMessage, status);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
