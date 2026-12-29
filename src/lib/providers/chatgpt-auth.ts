// "Sign in with ChatGPT" for open-source apps, written from OpenAI's docs:
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
// https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
//
// 1. A random secret (the verifier) stays here; only its hash goes into the
//    sign-in address, with a state and a nonce that the answer must repeat.
// 2. The reader signs in on OpenAI's own page and allows ReadDial there.
//    ReadDial never sees the password.
// 3. OpenAI sends the browser to a 127.0.0.1 address with a one-time code
//    (chatgpt-connect.ts catches it before it goes to the network).
// 4. The code and the secret together are exchanged for tokens, and the signed
//    ID token that comes along is checked.
// Tokens are never put in an error message or a log line.
// Pure module: storage is in chatgpt-session.ts, the browser part in chatgpt-connect.ts.

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`;
const KEYS_URL = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = 'https://api.openai.com/v1';
export const REDIRECT_URI = 'http://127.0.0.1:14551/auth/callback';

/** The client id of a first sign-in. OpenAI's answer gives this installation its own. */
export const FIRST_CLIENT_ID = 'dynamic_agent_client';
/** Lets ReadDial's requests count against the reader's plan. */
export const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
// OpenAI's example also asks for `profile email`: the reader's name and e-mail
// address, which ReadDial has no use for. Without `openid` the sign-in is refused.
const SCOPES = `openid offline_access resource.invoke ${PLAN_SCOPE}`;

/** A sign-in that takes longer is refused. */
export const SIGN_IN_TTL_MS = 10 * 60_000;

export type SignInErrorKind =
  | 'denied' // the reader (or their workspace) did not allow ReadDial
  | 'expired' // longer than SIGN_IN_TTL_MS, or the page was loaded a second time
  | 'refused' // OpenAI said no for another reason, or the answer is not for this sign-in
  | 'network'
  | 'bad-response';

export class SignInError extends Error {
  constructor(
    readonly kind: SignInErrorKind,
    /** OpenAI's error code or what did not match; never a token. */
    readonly detail = '',
  ) {
    super(detail);
    this.name = 'SignInError';
  }
}

/** What has to be remembered between opening OpenAI's page and its answer. */
export interface PendingSignIn {
  state: string;
  nonce: string;
  verifier: string;
  clientId: string;
  startedAt: number;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** ms since 1970. */
  expiresAt: number;
}

type Fetch = typeof fetch;
const defaultFetch: Fetch = (input, init) => fetch(input, init);

export async function startSignIn(
  /** From an earlier sign-in, if any. */
  clientId: string | undefined,
  /** Names this installation to OpenAI; a random id, the same every time. */
  hostId: string,
  now = Date.now(),
): Promise<{ url: string; pending: PendingSignIn }> {
  const pending: PendingSignIn = {
    state: random(24),
    nonce: random(24),
    verifier: random(32),
    clientId: clientId ?? FIRST_CLIENT_ID,
    startedAt: now,
  };
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
  const params = new URLSearchParams({
    client_id: pending.clientId,
    ext_agent_host_id: hostId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    resource: RESOURCE,
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: base64Url(new Uint8Array(hash)),
    code_challenge_method: 'S256',
  });
  if (!clientId) params.set('agent_name_hint', 'ReadDial');
  return { url: `${AUTHORIZE_URL}?${params}`, pending };
}

/** Reads OpenAI's answer, and exchanges its code for tokens. `query`: what came after "?" in the callback address. */
export async function finishSignIn(
  query: string,
  pending: PendingSignIn | null,
  now = Date.now(),
  fetchFn: Fetch = defaultFetch,
): Promise<{ clientId: string; tokens: Tokens }> {
  const answer = new URLSearchParams(query);
  if (!pending) throw new SignInError('expired', 'no_sign_in');
  if (answer.get('state') !== pending.state) throw new SignInError('refused', 'wrong_state');
  const issuer = answer.get('iss');
  if (issuer !== null && issuer !== ISSUER) throw new SignInError('refused', 'wrong_issuer');
  if (now - pending.startedAt > SIGN_IN_TTL_MS) throw new SignInError('expired', 'too_late');
  const error = answer.get('error');
  if (error !== null) throw new SignInError(error === 'access_denied' ? 'denied' : 'refused', error);
  const code = answer.get('code');
  const clientId = answer.get('client_id') ?? pending.clientId;
  if (!code || clientId === FIRST_CLIENT_ID) throw new SignInError('bad-response', code ? 'no_client_id' : 'no_code');

  const json = await tokenRequest(
    {
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: pending.verifier,
      redirect_uri: REDIRECT_URI,
      resource: RESOURCE,
    },
    fetchFn,
  );
  if (typeof json.id_token !== 'string') throw new SignInError('bad-response', 'no_id_token');
  await checkIdToken(json.id_token, clientId, pending.nonce, now, fetchFn);
  // The reader can untick this on OpenAI's page; without it no request would work.
  if (typeof json.scope === 'string' && !json.scope.split(/\s+/).includes(PLAN_SCOPE)) throw new SignInError('denied', 'no_plan_scope');
  return { clientId, tokens: readTokens(json, now) };
}

/** OpenAI's words for "this connection is over". Anything else (no internet, a server error) keeps the tokens. */
const ENDED = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

/** True when renewing failed because the reader has to sign in again. */
export function connectionEnded(error: unknown): boolean {
  return error instanceof SignInError && ENDED.has(error.detail);
}

/** New tokens for old ones. The refresh token changes every time; the old one is then worthless. */
export async function renewTokens(clientId: string, tokens: Tokens, now = Date.now(), fetchFn: Fetch = defaultFetch): Promise<Tokens> {
  const json = await tokenRequest(
    { grant_type: 'refresh_token', client_id: clientId, refresh_token: tokens.refreshToken, resource: RESOURCE },
    fetchFn,
  );
  return readTokens(json, now, tokens.refreshToken);
}

/** Ends the connection at OpenAI too. Resolves to whether OpenAI confirmed it. */
export async function revokeTokens(clientId: string, tokens: Tokens, fetchFn: Fetch = defaultFetch): Promise<boolean> {
  try {
    const response = await post(
      REVOKE_URL,
      { token: tokens.refreshToken, token_type_hint: 'refresh_token', client_id: clientId },
      fetchFn,
    );
    return response.ok;
  } catch {
    return false;
  }
}

function post(url: string, fields: Record<string, string>, fetchFn: Fetch): Promise<Response> {
  return fetchFn(url, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(30_000),
  });
}

async function tokenRequest(fields: Record<string, string>, fetchFn: Fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await post(TOKEN_URL, fields, fetchFn);
  } catch {
    throw new SignInError('network');
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.ok && isRecord(json)) return json;
  // Only OpenAI's error code, never the rest of the answer.
  const error = isRecord(json) ? json.error : undefined;
  const code = typeof error === 'string' ? error : isRecord(error) && typeof error.code === 'string' ? error.code : `http_${response.status}`;
  throw new SignInError(response.status >= 500 ? 'network' : response.ok ? 'bad-response' : 'refused', code);
}

function readTokens(json: Record<string, unknown>, now: number, oldRefreshToken?: string): Tokens {
  const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : oldRefreshToken;
  if (typeof json.access_token !== 'string' || !refreshToken) throw new SignInError('bad-response', 'no_tokens');
  const seconds = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  return { accessToken: json.access_token, refreshToken, expiresAt: now + seconds * 1000 };
}

/** Signature, issuer, audience, time and nonce: the tokens are OpenAI's, for this ReadDial and for this sign-in. */
export async function checkIdToken(
  token: string,
  clientId: string,
  nonce: string,
  now = Date.now(),
  fetchFn: Fetch = defaultFetch,
): Promise<void> {
  const bad = (why: string) => new SignInError('bad-response', `id_token_${why}`);
  const [head, body, signature] = token.split('.');
  if (!head || !body || !signature) throw bad('form');
  const header = decodeJson(head);
  const claims = decodeJson(body);
  if (!header || !claims) throw bad('form');
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw bad('algorithm');

  let keys: unknown;
  try {
    const response = await fetchFn(KEYS_URL, { credentials: 'omit', signal: AbortSignal.timeout(20_000) });
    keys = ((await response.json()) as { keys?: unknown }).keys;
  } catch {
    throw new SignInError('network');
  }
  const jwk = (Array.isArray(keys) ? keys : []).find((key) => isRecord(key) && key.kid === header.kid && key.kty === 'RSA') as
    | JsonWebKey
    | undefined;
  if (!jwk) throw bad('key');
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const valid = await crypto.subtle
    .importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, algorithm, false, ['verify'])
    .then((key) => crypto.subtle.verify(algorithm, key, fromBase64Url(signature), new TextEncoder().encode(`${head}.${body}`)))
    .catch(() => false);
  if (!valid) throw bad('signature');

  const seconds = now / 1000;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER) throw bad('issuer');
  if (!audience.includes(clientId)) throw bad('audience');
  // The computer's clock may be a little off.
  if (typeof claims.exp !== 'number' || claims.exp < seconds - 60) throw bad('expired');
  if (typeof claims.iat !== 'number' || claims.iat > seconds + 60) throw bad('date');
  if (claims.nonce !== nonce) throw bad('nonce');
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    return isRecord(json) ? json : null;
  } catch {
    return null;
  }
}

function random(bytes: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
