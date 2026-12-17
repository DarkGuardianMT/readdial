// The provider the side panel uses: the user's chosen provider, wrapped in the
// spending guard with the counter in chrome.storage.local.

import { withBudgetGuard } from '../budget/guard';
import { browserSpendStore } from '../budget/spend-storage';
import { sendIfSiteAllowed } from '../settings/cloud-sites';
import type { Limits, Settings } from '../settings/schema';
import { createProvider } from './create-provider';
import { withSendCounter, type SentText } from './counting-provider';
import type { ChatProvider, ChatResult } from './types';

export interface GuardedProviderOptions {
  /** Every request that passes the guard and leaves the device is counted. */
  onSend?: (sent: SentText) => void;
  /**
   * Asked once more right before a request leaves the device, after the guard
   * has read the spending counter. If the reader forgot the site or changed the
   * provider in the meantime, the request is cancelled instead of sent.
   */
  mayStillSend?: () => boolean;
  /**
   * The site the text comes from, when sending it needs the reader's yes. The
   * stored list is then read again for every request: a Forget in another
   * window counts at once, also before this panel has heard of it.
   */
  site?: string;
  /** The limits as they are now; by default those of `settings`. */
  getLimits?: () => Limits;
}

export function createGuardedProvider(settings: Settings, apiKey: string, options: GuardedProviderOptions = {}): ChatProvider {
  let provider = createProvider(settings, apiKey);
  if (options.onSend) provider = withSendCounter(provider, options.onSend);
  if (options.mayStillSend || options.site) {
    provider = withSendGate(provider, options.mayStillSend ?? (() => true), options.site);
  }
  return withBudgetGuard(provider, {
    getLimits: options.getLimits ?? (() => settings.limits),
    store: browserSpendStore,
  });
}

/** Cancels a request that may no longer leave the device. Local providers are left alone. */
export function withSendGate(provider: ChatProvider, mayStillSend: () => boolean, site?: string): ChatProvider {
  if (!provider.sendsTextOffDevice) return provider;
  const cancelled = () => new DOMException('Sending is no longer allowed', 'AbortError');
  return {
    ...provider,
    async chat(messages, options) {
      const send = (): Promise<ChatResult> =>
        mayStillSend() && !options?.signal?.aborted ? provider.chat(messages, options) : Promise.reject(cancelled());
      if (site === undefined) return send();
      const sent = await sendIfSiteAllowed(site, send);
      if (!sent) throw cancelled();
      return sent.answer;
    },
  };
}
