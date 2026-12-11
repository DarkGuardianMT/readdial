// Counts the reader's text that a provider sends off the device, so the panel
// can say how much of a page went to the cloud.
// Pure module, unit-tested.

import type { ChatProvider } from './types';

export interface SentText {
  requests: number;
  /** Characters of the reader's text (the user messages), not of our prompts. */
  characters: number;
}

export const NOTHING_SENT: SentText = { requests: 0, characters: 0 };

export function withSendCounter(provider: ChatProvider, onSend: (sent: SentText) => void): ChatProvider {
  if (!provider.sendsTextOffDevice) return provider;
  return {
    ...provider,
    chat: (messages, options) => {
      const characters = messages
        .filter((message) => message.role === 'user')
        .reduce((sum, message) => sum + message.content.length, 0);
      onSend({ requests: 1, characters });
      return provider.chat(messages, options);
    },
  };
}
