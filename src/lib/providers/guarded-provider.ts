// The provider the side panel uses: the user's chosen provider, wrapped in the
// spending guard with the counter in chrome.storage.local.

import { withBudgetGuard } from '../budget/guard';
import { browserSpendStore } from '../budget/spend-storage';
import type { Settings } from '../settings/schema';
import { createProvider } from './create-provider';
import type { ChatProvider } from './types';

export function createGuardedProvider(settings: Settings, apiKey: string): ChatProvider {
  return withBudgetGuard(createProvider(settings, apiKey), {
    getLimits: () => settings.limits,
    store: browserSpendStore,
  });
}
