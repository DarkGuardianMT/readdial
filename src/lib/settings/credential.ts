// What the chosen provider needs to answer: OpenRouter a key, ChatGPT a
// connection, a model on this computer nothing. ReadDial only looks at whether
// it is there and whether it changed; for ChatGPT it is the connection's id,
// not its token (see providers/chatgpt-session.ts).

import { loadChatGpt, watchChatGpt } from '../providers/chatgpt-session';
import type { Settings } from './schema';
import { loadApiKey, watchApiKey } from './storage';

/** The credential of the chosen provider, '' when it is missing or not needed. */
export function credentialOf(settings: Pick<Settings, 'provider'>, apiKey: string, chatGptId: string): string {
  switch (settings.provider) {
    case 'openrouter':
      return apiKey;
    case 'chatgpt':
      return chatGptId;
    case 'webllm':
    case 'ollama':
      return '';
  }
}

export async function loadCredential(settings: Pick<Settings, 'provider'>): Promise<string> {
  const [apiKey, chatGpt] = await Promise.all([loadApiKey(), loadChatGpt()]);
  return credentialOf(settings, apiKey, chatGpt.id);
}

/** Called when a key or connection is added, replaced or removed; not when ChatGPT's token is renewed. */
export function watchCredentials(callback: () => void): () => void {
  const stopKey = watchApiKey(callback);
  const stopChatGpt = watchChatGpt((now, before) => {
    if (now.id !== before.id) callback();
  });
  return () => {
    stopKey();
    stopChatGpt();
  };
}
