import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  FIRST_CLIENT_ID,
  PLAN_SCOPE,
  REDIRECT_URI,
  SIGN_IN_TTL_MS,
  SignInError,
  finishSignIn,
  startSignIn,
  type PendingSignIn,
} from '@/lib/providers/chatgpt-auth';
import { credentialOf, loadCredential, watchCredentials } from '@/lib/settings/credential';
import { saveApiKey } from '@/lib/settings/storage';
import { accessToken, disconnectChatGpt, keepSignIn, loadChatGpt, planNoteSeen, signInIds } from '@/lib/providers/chatgpt-session';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function idToken(claims: Record<string, unknown>, key = privateKey): string {
  const body = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const field = (init: RequestInit | undefined, name: string) => (init?.body as URLSearchParams).get(name);

/** OpenAI's sign-in server; `change` spoils one thing. */
function server(pending: PendingSignIn, change: { claims?: Record<string, unknown>; answer?: Record<string, unknown>; key?: typeof privateKey } = {}) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith('/jwks.json')) return json(200, { keys });
    expect(field(init, 'code_verifier')).toBe(pending.verifier);
    const now = Date.now() / 1000;
    const claims = { iss: 'https://auth.openai.com', aud: 'client-1', iat: now, exp: now + 3600, nonce: pending.nonce, ...change.claims };
    return json(200, {
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      expires_in: 3600,
      scope: `openid ${PLAN_SCOPE}`,
      id_token: idToken(claims, change.key),
      ...change.answer,
    });
  });
}

const answerTo = (pending: PendingSignIn, more: Record<string, string> = {}) =>
  new URLSearchParams({ code: 'code-1', state: pending.state, client_id: 'client-1', iss: 'https://auth.openai.com', ...more }).toString();

const failure = (work: Promise<unknown>) =>
  work.then(
    () => 'worked',
    (error: unknown) => `${(error as SignInError).kind}: ${(error as SignInError).detail}`,
  );

describe('signing in with ChatGPT', () => {
  it('asks for the plan, with only the hash of the secret in the address', async () => {
    const { url, pending } = await startSignIn(undefined, 'urn:uuid:1');
    const address = new URL(url);
    expect(address.origin + address.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    const params = Object.fromEntries(address.searchParams);
    expect(params).toMatchObject({
      client_id: FIRST_CLIENT_ID,
      agent_name_hint: 'ReadDial',
      ext_agent_host_id: 'urn:uuid:1',
      redirect_uri: REDIRECT_URI,
      state: pending.state,
      nonce: pending.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
    });
    // Not the reader's name (profile) or e-mail address (email).
    expect(params.scope).toBe(`openid offline_access resource.invoke ${PLAN_SCOPE}`);
    expect(url).not.toContain(pending.verifier);

    const again = new URL((await startSignIn('client-1', 'urn:uuid:1')).url).searchParams;
    expect(again.get('client_id')).toBe('client-1');
    expect(again.has('agent_name_hint')).toBe(false);
  });

  it('exchanges the code for tokens', async () => {
    const { pending } = await startSignIn(undefined, 'h');
    const now = Date.now();
    expect(await finishSignIn(answerTo(pending), pending, now, server(pending))).toEqual({
      clientId: 'client-1',
      tokens: { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: now + 3600_000 },
    });
  });

  it('refuses an answer that is not for this sign-in, before asking for tokens', async () => {
    const { pending } = await startSignIn(undefined, 'h');
    const fetchMock = server(pending);
    const now = Date.now();
    const finish = (query: string, at = now, which: PendingSignIn | null = pending) => failure(finishSignIn(query, which, at, fetchMock));
    expect(await finish(answerTo(pending, { state: 'other' }))).toBe('refused: wrong_state');
    expect(await finish(answerTo(pending, { iss: 'https://evil.test' }))).toBe('refused: wrong_issuer');
    expect(await finish(answerTo(pending), now + SIGN_IN_TTL_MS + 1)).toBe('expired: too_late');
    expect(await finish(answerTo(pending), now, null)).toBe('expired: no_sign_in');
    expect(await finish(new URLSearchParams({ state: pending.state, error: 'access_denied' }).toString())).toBe('denied: access_denied');
    expect(await finish(new URLSearchParams({ state: pending.state, code: 'x' }).toString())).toBe('bad-response: no_client_id');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks the signed ID token', async () => {
    const { pending } = await startSignIn(undefined, 'h');
    const finish = (change: Parameters<typeof server>[1]) =>
      failure(finishSignIn(answerTo(pending), pending, Date.now(), server(pending, change)));
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect(await finish({ key: other })).toBe('bad-response: id_token_signature');
    expect(await finish({ claims: { nonce: 'other' } })).toBe('bad-response: id_token_nonce');
    expect(await finish({ claims: { aud: 'someone-else' } })).toBe('bad-response: id_token_audience');
    expect(await finish({ claims: { iss: 'https://evil.test' } })).toBe('bad-response: id_token_issuer');
    expect(await finish({ claims: { exp: 1000 } })).toBe('bad-response: id_token_expired');
    expect(await finish({ answer: { id_token: 'not-a-token' } })).toBe('bad-response: id_token_form');
  });

  it('counts a sign-in without the plan as not allowed', async () => {
    const { pending } = await startSignIn(undefined, 'h');
    const work = finishSignIn(answerTo(pending), pending, Date.now(), server(pending, { answer: { scope: 'openid profile' } }));
    expect(await failure(work)).toBe('denied: no_plan_scope');
  });
});

describe('the ChatGPT connection', () => {
  const HOUR = 3600_000;
  beforeEach(() => {
    fakeBrowser.reset();
    vi.unstubAllGlobals();
  });
  const connect = (expiresAt: number) => keepSignIn('client-1', { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt });

  it('keeps one id for this installation, and tells the panel nothing secret', async () => {
    const first = await signInIds();
    expect(first).toEqual({ clientId: undefined, hostId: expect.stringMatching(/^urn:uuid:/) });
    await connect(Date.now() + HOUR);
    expect(await signInIds()).toEqual({ clientId: 'client-1', hostId: first.hostId });
    const connection = await loadChatGpt();
    expect(connection).toEqual({ id: expect.stringMatching(/^\d+$/), ended: false, firstUse: true });
    await planNoteSeen();
    await connect(Date.now() + HOUR);
    // Told once is enough, also after signing in again.
    expect((await loadChatGpt()).firstUse).toBe(false);
  });

  it('uses a valid token, and renews one at a time when it runs out', async () => {
    let round = 1;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      // The refresh token works once: a second request with the old one would end the connection.
      if (field(init, 'refresh_token') !== `refresh-${round}`) return json(400, { error: 'refresh_token_reused' });
      round++;
      return json(200, { access_token: `access-${round}`, refresh_token: `refresh-${round}`, expires_in: 3600 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await connect(Date.now() + HOUR);
    expect(await accessToken()).toBe('access-1');
    expect(fetchMock).not.toHaveBeenCalled();

    await connect(Date.now() + 1000);
    expect(await Promise.all([accessToken(), accessToken(), accessToken()])).toEqual(['access-2', 'access-2', 'access-2']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // OpenAI refused this one although its time is not up: two requests that failed with it renew it once.
    expect(await Promise.all([accessToken('access-2'), accessToken('access-2')])).toEqual(['access-3', 'access-3']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays connected when the internet or the server fails, and ends when OpenAI says so', async () => {
    await connect(Date.now() - 1);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(accessToken()).rejects.toMatchObject({ kind: 'network' });
    vi.stubGlobal('fetch', vi.fn(async () => json(503, {})));
    await expect(accessToken()).rejects.toMatchObject({ kind: 'network' });
    expect((await loadChatGpt()).id).not.toBe('');

    vi.stubGlobal('fetch', vi.fn(async () => json(400, { error: 'invalid_grant' })));
    await expect(accessToken()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(await loadChatGpt()).toEqual({ id: '', ended: true, firstUse: false });
    expect((await signInIds()).clientId).toBe('client-1');
  });

  it('disconnects here first, then at OpenAI', async () => {
    await connect(Date.now() + HOUR);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(await loadChatGpt()).toEqual({ id: '', ended: false, firstUse: false });
      expect(field(init, 'token')).toBe('refresh-1');
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await disconnectChatGpt()).toBe(true);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://auth.openai.com/api/accounts/oauth/revoke');
    await expect(accessToken()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(JSON.stringify(await fakeBrowser.storage.local.get(null as never))).not.toMatch(/access-|refresh-/);
  });

  it('is the credential of ChatGPT only, and a renewed token is no other credential', async () => {
    const changed = vi.fn();
    const stop = watchCredentials(changed);
    await saveApiKey('sk-or-1');
    await connect(Date.now() - 1);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    const { id } = await loadChatGpt();
    expect(await loadCredential({ provider: 'chatgpt' })).toBe(id);
    expect(await loadCredential({ provider: 'openrouter' })).toBe('sk-or-1');
    expect(credentialOf({ provider: 'webllm' }, 'sk-or-1', id)).toBe('');

    // Otherwise every hour the requests on their way would be stopped.
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 })));
    expect(await accessToken()).toBe('access-2');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
  });
});
