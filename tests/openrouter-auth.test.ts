import { createHash, webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  ConnectError,
  describeConnectError,
  exchangeAuthCode,
  readAuthCallback,
  startOpenRouterAuth,
} from '@/lib/providers/openrouter-auth';
import { DEFAULT_CLOUD_MODEL, DEFAULT_SETTINGS, withCloudDefaults } from '@/lib/settings/schema';

const CALLBACK = 'https://abc.chromiumapp.org/openrouter';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('startOpenRouterAuth', () => {
  it('sends only the hash of the secret, as unpadded base64url', async () => {
    const { url, verifier, state } = await startOpenRouterAuth(CALLBACK, webcrypto as unknown as Crypto);
    const params = new URL(url).searchParams;
    expect(url.startsWith('https://openrouter.ai/auth?')).toBe(true);
    expect(params.get('callback_url')).toBe(CALLBACK);
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(url).not.toContain(verifier);
    expect(params.get('state')).toBe(state);
    expect(params.get('key_label')).toBe('ReadDial');
    expect(params.get('limit')).toBe('5');
  });

  it('makes a new secret every time', async () => {
    const a = await startOpenRouterAuth(CALLBACK);
    const b = await startOpenRouterAuth(CALLBACK);
    expect(a.verifier).not.toBe(b.verifier);
    expect(a.state).not.toBe(b.state);
    expect(a.verifier).toMatch(/^[\w-]{43}$/);
  });
});

describe('readAuthCallback', () => {
  it('returns the code when the state matches', () => {
    expect(readAuthCallback(`${CALLBACK}?code=c-1&state=s1`, 's1')).toBe('c-1');
  });

  it('refuses another state, a missing code and a closed window', () => {
    expect(() => readAuthCallback(`${CALLBACK}?code=c-1&state=other`, 's1')).toThrow(ConnectError);
    expect(() => readAuthCallback(`${CALLBACK}?state=s1`, 's1')).toThrow(ConnectError);
    try {
      readAuthCallback(undefined, 's1');
    } catch (error) {
      expect((error as ConnectError).kind).toBe('cancelled');
    }
  });
});

describe('exchangeAuthCode', () => {
  it('posts code and secret and returns the key', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { key: ' sk-or-v1-new ', user_id: 'u' }));
    await expect(exchangeAuthCode('c-1', 'secret', fetchMock)).resolves.toBe('sk-or-v1-new');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/auth/keys');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ code: 'c-1', code_verifier: 'secret', code_challenge_method: 'S256' });
  });

  it('turns OpenRouter errors into plain messages', async () => {
    const cases: [Response | Error, string][] = [
      [jsonResponse(403, { error: { message: 'Authorization code expired' } }), 'expired'],
      [jsonResponse(403, { error: { message: 'Invalid code or code_verifier' } }), 'refused'],
      [jsonResponse(200, { nokey: true }), 'bad-response'],
      [new TypeError('Failed to fetch'), 'network'],
    ];
    for (const [answer, kind] of cases) {
      const fetchMock = vi.fn(async () => {
        if (answer instanceof Error) throw answer;
        return answer;
      });
      const error = await exchangeAuthCode('c', 'v', fetchMock).catch((caught: unknown) => caught);
      expect((error as ConnectError).kind).toBe(kind);
    }
  });

  it('keeps the reason next to the message', () => {
    expect(describeConnectError(new ConnectError('cancelled', 'The user did not approve access.'))).toBe(
      'The OpenRouter window was closed before ReadDial got a key. (The user did not approve access.)',
    );
  });
});

describe('withCloudDefaults', () => {
  it('switches to the cloud and fills in the model only when none is set', () => {
    expect(withCloudDefaults(DEFAULT_SETTINGS)).toMatchObject({ provider: 'openrouter', model: DEFAULT_CLOUD_MODEL });
    expect(withCloudDefaults({ ...DEFAULT_SETTINGS, model: 'vendor/other' }).model).toBe('vendor/other');
  });
});
