// The provider the side panel uses: the user's chosen provider, wrapped in the
// spending guard with the counter in chrome.storage.local.

import { withBudgetGuard } from '../budget/guard';
import { browserSpendStore } from '../budget/spend-storage';
import type { Settings } from '../settings/schema';
import { createProvider } from './create-provider';
import { withSendCounter, type SentText } from './counting-provider';
import type { ChatProvider } from './types';

/** With onSend, every request that passes the guard and leaves the device is counted. */
export function createGuardedProvider(settings: Settings, apiKey: string, onSend?: (sent: SentText) => void): ChatProvider {
  const provider = createProvider(settings, apiKey);
  return withBudgetGuard(onSend ? withSendCounter(provider, onSend) : provider, {
    getLimits: () => settings.limits,
    store: browserSpendStore,
  });
}
