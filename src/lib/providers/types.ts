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
  /**
   * JSON Schema of that object. The local model cannot write anything that does
   * not fit it; cloud providers get the shape from the prompt and ignore this.
   */
  jsonSchema?: Record<string, unknown>;
  /**
   * Called with the answer so far while the model is still writing. Providers
   * that answer in one piece never call it.
   */
  onText?: (text: string) => void;
  /** Lets the caller cancel the request (for example when the panel closes). */
  signal?: AbortSignal;
  /**
   * How urgent the request is. A model that answers one request at a time (the
   * local model) runs "user" requests first, and pauses a "background" request
   * that is running for them; it is started again afterwards. Cloud providers
   * answer requests side by side and ignore this. Default: "user".
   */
  priority?: ChatPriority;
  /**
   * Set by withSendGate. A provider that has to wait for something before its
   * request (a new token) starts the request through this, so the reader's yes
   * is read again at that moment. Rejects with an AbortError when it is gone.
   */
  leave?: <T>(request: () => Promise<T>) => Promise<T>;
}

/** "user": the reader is waiting for it (a click). "background": work done ahead of time. */
export type ChatPriority = 'user' | 'background';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Cost of this request in US dollars, when the provider reports it. */
  costUsd?: number;
}

/** How fast a model on this device answered. */
export interface Speed {
  /** Seconds until the first word. */
  firstTokenSeconds: number;
  tokensPerSecond: number;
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
  /** Only from the local model. */
  speed?: Speed;
}

export interface ChatProvider {
  /** Stable id, e.g. "openrouter"; later "webllm", "ollama", "gemini-nano". */
  id: string;
  label: string;
  /** True when text leaves the user's device (cloud). Drives the privacy notice. */
  sendsTextOffDevice: boolean;
  /** Requests count against a plan the reader pays for already: they cost no money, so no budget holds them back. */
  paidByPlan?: boolean;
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
  | 'data-policy' // only companies that may keep the text run this model
  | 'network' // no connection
  | 'aborted' // cancelled by the caller
  | 'bad-response' // the reply had an unexpected shape
  | 'device' // this computer cannot run the local model, or ran out of graphics memory
  | 'elsewhere' // the local model runs in another ReadDial window (one at a time)
  | 'storage' // no disk space for the local model
  | 'model-missing' // the local model has not been downloaded
  | 'ollama-off' // Ollama is not running
  | 'ollama-blocked' // Ollama runs, but does not let this extension in
  | 'ollama-model' // the chosen model is not in Ollama, or is one of its cloud models
  | 'plan-limit' // the ChatGPT plan's usage limit is reached
  | 'plan-refused' // OpenAI does not let this ChatGPT account be used here; signing in again does not help
  | 'sign-in'; // the ChatGPT connection ended: the reader has to sign in again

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
