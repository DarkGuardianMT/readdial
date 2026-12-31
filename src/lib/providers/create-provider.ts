import { whileBuiltInModelIsOff } from '../local/one-model';
import { panelModel } from '../local/panel-model';
import type { Settings } from '../settings/schema';
import { createChatGptProvider } from './chatgpt';
import { accessToken } from './chatgpt-session';
import { createOllamaProvider } from './ollama';
import { hasOllamaAccess } from './ollama-access';
import { createOpenRouterProvider } from './openrouter';
import { ProviderError, type ChatProvider } from './types';
import { createWebLLMProvider } from './webllm';

/** Builds the provider the user picked in Settings. `credential`: see settings/credential.ts. */
export function createProvider(settings: Settings, credential: string): ChatProvider {
  switch (settings.provider) {
    case 'webllm':
      return createWebLLMProvider({ model: settings.localModel, engine: panelModel });
    case 'ollama': {
      const model = settings.ollamaModel;
      return createOllamaProvider({
        model,
        holdCard: async (signal, work) => {
          // Taken back in Chrome's own settings: the request would look like an Ollama that is closed.
          if (!(await hasOllamaAccess())) throw new ProviderError('ollama-blocked', '');
          return whileBuiltInModelIsOff(model, signal, work);
        },
      });
    }
    case 'openrouter':
      return createOpenRouterProvider({ apiKey: credential, model: settings.model.trim() });
    case 'chatgpt':
      // Its token is asked for right before each request: it lives for an hour.
      return createChatGptProvider({ getToken: accessToken });
  }
}
