// The provider the side panel uses: the user's chosen provider, wrapped in the
// spending guard with the counter in chrome.storage.local.

import { withBudgetGuard } from '../budget/guard';
import { browserSpendStore } from '../budget/spend-storage';
import type { Settings } from '../settings/schema';
import { createProvider } from './create-provider';
import { withSendCounter, type SentText } from './counting-provider';
import type { ChatProvider } from './types';

export interface GuardedProviderOptions {
  /** Every request that passes the guard and leaves the device is counted. */
  onSend?: (sent: SentText) => void;
  /**
   * Asked once more right before a request leaves the device, after the guard
   * has read the spending counter. If the reader forgot the site or changed the
   * provider in the meantime, the request is cancelled instead of sent.
   */
  mayStillSend?: () => boolean;
}

export function createGuardedProvider(settings: Settings, apiKey: string, options: GuardedProviderOptions = {}): ChatProvider {
  let provider = createProvider(settings, apiKey);
  if (options.onSend) provider = withSendCounter(provider, options.onSend);
  if (options.mayStillSend) provider = withSendGate(provider, options.mayStillSend);
  return withBudgetGuard(provider, {
    getLimits: () => settings.limits,
    store: browserSpendStore,
  });
}

/** Cancels a request that may no longer leave the device. Local providers are left alone. */
export function withSendGate(provider: ChatProvider, mayStillSend: () => boolean): ChatProvider {
  if (!provider.sendsTextOffDevice) return provider;
  return {
    ...provider,
    chat(messages, options) {
      if (!mayStillSend()) return Promise.reject(new DOMException('Sending is no longer allowed', 'AbortError'));
      return provider.chat(messages, options);
    },
  };
}
