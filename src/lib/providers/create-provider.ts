import type { Settings } from '../settings/schema';
import { createOpenRouterProvider } from './openrouter';
import type { ChatProvider } from './types';

/** Builds the provider the user picked in Settings. */
export function createProvider(settings: Settings, apiKey: string): ChatProvider {
  switch (settings.provider) {
    case 'openrouter':
      return createOpenRouterProvider({ apiKey, model: settings.model.trim() });
  }
}
