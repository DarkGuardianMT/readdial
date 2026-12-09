// The one interface every model provider sits behind: cloud (OpenRouter),
// later in-browser (WebLLM), on-device (Gemini Nano) and local servers
// (Ollama, LM Studio). The side panel and the eval scripts only talk to this.
// Pure module: no browser APIs, so Node scripts can use it too.

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  /** Ask for a JSON object as the answer, where the model supports it. */
  responseFormat?: 'json';
  /** Lets the caller cancel the request (for example when the panel closes). */
  signal?: AbortSignal;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Cost of this request in US dollars, when the provider reports it. */
  costUsd?: number;
}

export interface ChatResult {
  text: string;
  /** The model that actually answered, as the provider reports it. */
  model: string;
  usage?: Usage;
  /**
   * Why the model stopped, as reported: "stop" when it finished, "length" when
   * it hit the token limit and the text is cut off.
   */
  finishReason?: string;
}

export interface ChatProvider {
  /** Stable id, e.g. "openrouter"; later "webllm", "ollama", "gemini-nano". */
  id: string;
  label: string;
  /** True when text leaves the user's device (cloud). Drives the privacy notice. */
  sendsTextOffDevice: boolean;
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResult>;
}

export type ProviderErrorKind =
  | 'auth' // key missing, wrong or disabled
  | 'credits' // no credits left on the account or the key
  | 'forbidden' // blocked by the provider (moderation, provider-side budget)
  | 'rate-limit'
  | 'timeout'
  | 'unavailable' // model down or no provider available
  | 'bad-request' // usually an unknown model id
  | 'network' // no connection
  | 'aborted' // cancelled by the caller
  | 'bad-response'; // the reply had an unexpected shape

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly status: number | undefined;

  constructor(kind: ProviderErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = status;
  }
}
