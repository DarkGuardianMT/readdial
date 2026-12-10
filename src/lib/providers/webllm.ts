// The model on the user's own device, behind the same interface as the cloud.

import type { LocalEngine } from '../local/engine';
import { getLocalModel, type LocalModelId } from '../local/models';
import type { ChatProvider } from './types';

export function createWebLLMProvider(options: { model: LocalModelId; engine: Pick<LocalEngine, 'chat'> }): ChatProvider {
  return {
    id: 'webllm',
    label: `${getLocalModel(options.model).label} on this device`,
    sendsTextOffDevice: false,
    chat: (messages, chatOptions) => options.engine.chat(options.model, messages, chatOptions),
  };
}
