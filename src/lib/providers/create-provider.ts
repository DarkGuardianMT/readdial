import { localEngine } from '../local/local-engine';
import type { Settings } from '../settings/schema';
import { createOpenRouterProvider } from './openrouter';
import type { ChatProvider } from './types';
import { createWebLLMProvider } from './webllm';

/** Builds the provider the user picked in Settings. */
export function createProvider(settings: Settings, apiKey: string): ChatProvider {
  switch (settings.provider) {
    case 'webllm':
      return createWebLLMProvider({ model: settings.localModel, engine: localEngine });
    case 'openrouter':
      return createOpenRouterProvider({ apiKey, model: settings.model.trim() });
  }
}
