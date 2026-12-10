// Messages between the side panel and the worker that runs the local model.

import type { ChatMessage, ProviderErrorKind, Usage } from '../providers/types';
import type { LocalModelId } from './models';

export type WorkerRequest =
  | {
      type: 'load';
      model: LocalModelId;
      /** False when reading: never start a download of gigabytes unasked. */
      allowDownload: boolean;
    }
  | {
      type: 'chat';
      id: number;
      messages: ChatMessage[];
      maxTokens: number;
      temperature: number;
      /** JSON Schema, as text, that the answer must fit. */
      jsonSchema?: string;
    }
  | { type: 'interrupt' };

export interface LocalStats {
  /** Seconds until the first word. */
  firstTokenSeconds: number;
  tokensPerSecond: number;
}

export type WorkerResponse =
  | { type: 'progress'; phase: 'downloading' | 'loading' | 'preparing'; progress: number }
  | { type: 'loaded'; gpu: string }
  | { type: 'load-error'; kind: ProviderErrorKind; message: string }
  /** The whole answer so far. */
  | { type: 'text'; id: number; text: string }
  | { type: 'done'; id: number; text: string; finishReason: string; usage?: Usage; stats?: LocalStats }
  | { type: 'chat-error'; id: number; kind: ProviderErrorKind; message: string };
