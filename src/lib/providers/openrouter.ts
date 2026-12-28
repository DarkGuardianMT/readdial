// OpenRouter: one key, many cloud models, and per-key credit limits.
// https://openrouter.ai/docs/api-reference/overview

import { createOpenAICompatibleProvider } from './openai-compatible';
import { uiText } from '../i18n';
import { ProviderError, type ChatProvider } from './types';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

// Optional attribution headers: they only tell OpenRouter which app sent the
// request. No user data is in them.
const ATTRIBUTION_HEADERS = {
  'HTTP-Referer': 'https://github.com/DarkGuardianMT/readdial',
  'X-OpenRouter-Title': 'ReadDial',
};

// Only companies that do not collect the text may run the model. Without this,
// OpenRouter may also pick one that keeps the text and trains on it, unless the
// reader changed that in their account.
// https://openrouter.ai/docs/guides/routing/provider-selection
const NO_DATA_COLLECTION = { provider: { data_collection: 'deny' } };

export function createOpenRouterProvider(options: {
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
}): ChatProvider {
  const provider = createOpenAICompatibleProvider({
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: OPENROUTER_BASE_URL,
    apiKey: options.apiKey,
    model: options.model,
    sendsTextOffDevice: true,
    extraHeaders: ATTRIBUTION_HEADERS,
    extraBody: NO_DATA_COLLECTION,
    fetch: options.fetch,
  });
  return {
    ...provider,
    async chat(messages, chatOptions) {
      try {
        return await provider.chat(messages, chatOptions);
      } catch (error) {
        throw noCompanyLeft(error) ? new ProviderError('data-policy', uiText().errors['data-policy'], error.status) : error;
      }
    },
  };
}

/**
 * True when every company that runs this model collects data. OpenRouter's own
 * words send the reader to their account settings, which would not help here.
 */
function noCompanyLeft(error: unknown): error is ProviderError {
  return error instanceof ProviderError && error.status === 404 && /data policy/i.test(error.message);
}

export interface OpenRouterKeyInfo {
  /** Credit limit set on this key, in US dollars; null means no limit. */
  limit: number | null;
  limitRemaining: number | null;
  /** All-time usage of this key, in US dollars. */
  usage: number;
}

/** Reads the key's own credit limit, so the settings page can suggest one. */
export async function fetchOpenRouterKeyInfo(
  apiKey: string,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<OpenRouterKeyInfo | null> {
  try {
    const response = await fetchFn(`${OPENROUTER_BASE_URL}/key`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const json: unknown = await response.json();
    const data = typeof json === 'object' && json !== null ? (json as { data?: unknown }).data : null;
    if (typeof data !== 'object' || data === null) return null;
    const { limit, limit_remaining, usage } = data as Record<string, unknown>;
    return {
      limit: typeof limit === 'number' ? limit : null,
      limitRemaining: typeof limit_remaining === 'number' ? limit_remaining : null,
      usage: typeof usage === 'number' ? usage : 0,
    };
  } catch {
    return null;
  }
}
