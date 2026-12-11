// "Connect OpenRouter": OpenRouter's OAuth flow with PKCE, so the reader gets
// a key without copying one. https://openrouter.ai/docs/guides/overview/auth/oauth
//
// 1. A random secret (the verifier) stays here; only its SHA-256 hash (the
//    challenge) goes into the sign-in address.
// 2. The reader signs in at OpenRouter and allows ReadDial.
// 3. OpenRouter sends the browser back to our callback address with a code.
// 4. The code and the secret together are exchanged for a new key. A code
//    caught on the way is useless without the secret.
// Pure module: the browser part is in openrouter-connect.ts.

const AUTH_URL = 'https://openrouter.ai/auth';
const KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys';

/** Prefilled on OpenRouter's consent page; the reader can change it there. */
export const SUGGESTED_KEY_LIMIT_USD = 5;
export const KEY_LABEL = 'ReadDial';

export type ConnectErrorKind = 'cancelled' | 'refused' | 'expired' | 'network' | 'bad-response';

export class ConnectError extends Error {
  constructor(
    readonly kind: ConnectErrorKind,
    message = '',
  ) {
    super(message);
    this.name = 'ConnectError';
  }
}

const MESSAGES: Record<ConnectErrorKind, string> = {
  cancelled: 'The OpenRouter window was closed before ReadDial got a key.',
  refused: 'OpenRouter did not give ReadDial a key. Try again.',
  expired: 'This took more than 10 minutes, so OpenRouter did not accept it. Try again.',
  network: 'Could not reach OpenRouter. Check your internet connection.',
  'bad-response': 'OpenRouter sent an answer ReadDial could not read.',
};

export function describeConnectError(error: unknown): string {
  if (!(error instanceof ConnectError)) return error instanceof Error ? error.message : String(error);
  const base = MESSAGES[error.kind];
  return error.message && error.message !== base ? `${base} (${error.message})` : base;
}

export interface AuthRequest {
  url: string;
  /** The secret; it never leaves this browser except in the exchange request. */
  verifier: string;
  /** Echoed back by OpenRouter, so an answer to someone else's request is refused. */
  state: string;
}

export async function startOpenRouterAuth(callbackUrl: string, crypto: Crypto = globalThis.crypto): Promise<AuthRequest> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const params = new URLSearchParams({
    callback_url: callbackUrl,
    code_challenge: base64Url(new Uint8Array(hash)),
    code_challenge_method: 'S256',
    key_label: KEY_LABEL,
    limit: String(SUGGESTED_KEY_LIMIT_USD),
    state,
  });
  return { url: `${AUTH_URL}?${params}`, verifier, state };
}

/** The code from the address OpenRouter sent the browser back to. */
export function readAuthCallback(responseUrl: string | undefined, state: string): string {
  if (!responseUrl) throw new ConnectError('cancelled');
  let params: URLSearchParams;
  try {
    params = new URL(responseUrl).searchParams;
  } catch {
    throw new ConnectError('bad-response');
  }
  const code = params.get('code');
  if (params.get('state') !== state || !code) throw new ConnectError('refused', params.get('error') ?? '');
  return code;
}

export async function exchangeAuthCode(
  code: string,
  verifier: string,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<string> {
  let response: Response;
  try {
    response = await fetchFn(KEYS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ConnectError('network');
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = errorMessage(json);
    throw new ConnectError(/expired/i.test(message) ? 'expired' : 'refused', message || `HTTP ${response.status}`);
  }
  const key = typeof json === 'object' && json !== null ? (json as { key?: unknown }).key : undefined;
  if (typeof key !== 'string' || key.trim() === '') throw new ConnectError('bad-response');
  return key.trim();
}

function errorMessage(json: unknown): string {
  if (typeof json !== 'object' || json === null) return '';
  const error = (json as { error?: unknown }).error;
  if (typeof error === 'string') return error;
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : undefined;
  return typeof message === 'string' ? message : '';
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
