import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dropChatGptAccess } from '@/lib/providers/chatgpt-connect';
import { updateSettings } from '@/lib/settings/storage';
import { SignInError, finishSignIn } from '@/lib/providers/chatgpt-auth';
import {
  CHATGPT_ORIGINS,
  clearSignIn,
  completeSignIn,
  loadSignInState,
  onSignInTabLoaded,
  onSignInTabRemoved,
  openSignIn,
} from '@/lib/providers/chatgpt-connect';
import { loadChatGpt } from '@/lib/providers/chatgpt-session';

vi.mock('@/lib/providers/chatgpt-auth', async (original) => ({
  ...(await original<typeof import('@/lib/providers/chatgpt-auth')>()),
  finishSignIn: vi.fn(),
}));

interface Rule {
  id: number;
  action: { redirect: { regexSubstitution: string } };
  condition: { regexFilter: string; tabIds: number[] };
}

/** Chrome's rules, and what was opened. */
let rules: Rule[];
let opened: { id: number; url: string }[];
let allow: boolean;

beforeEach(() => {
  fakeBrowser.reset();
  rules = [];
  opened = [];
  allow = true;
  Object.assign(fakeBrowser, {
    permissions: { request: vi.fn(async () => allow), remove: vi.fn(async () => true) },
    declarativeNetRequest: {
      updateSessionRules: vi.fn(async (change: { removeRuleIds: number[]; addRules?: Rule[] }) => {
        rules = [...rules.filter((rule) => !change.removeRuleIds.includes(rule.id)), ...(change.addRules ?? [])];
      }),
    },
  });
  vi.spyOn(fakeBrowser.tabs, 'create').mockImplementation(async ({ url }) => {
    const tab = { id: 50 + opened.length, url: url as string };
    opened.push(tab);
    return tab as never;
  });
  vi.spyOn(fakeBrowser.tabs, 'update').mockImplementation((async (id: number, { url }: { url: string }) => {
    (opened.find((tab) => tab.id === id) as { url: string }).url = url;
  }) as never);
  vi.spyOn(fakeBrowser.tabs, 'remove').mockImplementation((async (id: number) => {
    opened = opened.filter((tab) => tab.id !== id);
  }) as never);
  vi.mocked(finishSignIn).mockReset();
});

describe('Continue with ChatGPT', () => {
  it('turns OpenAI’s return address into ReadDial’s page, only in the sign-in tab', async () => {
    expect(await openSignIn(7)).toBe(true);
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: CHATGPT_ORIGINS });
    expect(new URL(opened[0]?.url ?? '').host).toBe('auth.openai.com');
    expect(rules).toHaveLength(1);
    const { action, condition } = rules[0] as Rule;
    expect(condition.tabIds).toEqual([50]);
    const answer = 'http://127.0.0.1:14551/auth/callback?code=a&state=b';
    expect(answer.replace(new RegExp(condition.regexFilter), action.redirect.regexSubstitution.replace('\\1', '$1'))).toMatch(
      /^chrome-extension:\/\/[^/]+\/chatgpt-callback\.html\?code=a&state=b$/,
    );
    expect(new RegExp(condition.regexFilter).test('http://127.0.0.1:3000/auth/callback?code=a')).toBe(false);
    expect(await loadSignInState()).toBe('waiting');
  });

  it('opens nothing without access to OpenAI’s addresses', async () => {
    allow = false;
    expect(await openSignIn(7)).toBe(false);
    expect(opened).toEqual([]);
    expect(await loadSignInState()).toBe('idle');
  });

  it('keeps the tokens and takes the rule away when the reader is back', async () => {
    await openSignIn(7);
    vi.mocked(finishSignIn).mockResolvedValue({
      clientId: 'client-1',
      tokens: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 1000 },
    });
    expect(await completeSignIn('code=a')).toEqual({ error: null, panelTabId: 7 });
    expect(rules).toEqual([]);
    expect((await loadChatGpt()).id).not.toBe('');
    expect(await loadSignInState()).toBe('idle');
  });

  it('says how a sign-in failed, until it is cleared', async () => {
    await openSignIn(undefined);
    vi.mocked(finishSignIn).mockRejectedValue(new SignInError('denied', 'access_denied'));
    expect(await completeSignIn('error=access_denied')).toEqual({ error: 'denied', panelTabId: null });
    expect(await loadSignInState()).toBe('denied');
    // Loading the page again changes nothing.
    vi.mocked(finishSignIn).mockRejectedValue(new SignInError('expired', 'no_sign_in'));
    await completeSignIn('error=access_denied');
    expect(await loadSignInState()).toBe('denied');
    await clearSignIn();
    expect(await loadSignInState()).toBe('idle');
  });

  it('opens the callback page itself, once, when Chrome blocked it', async () => {
    await openSignIn(7);
    const signInPage = opened[0]?.url;
    const callback = `${fakeBrowser.runtime.getURL('/chatgpt-callback.html' as never)}`;
    // Pages on the way, a callback page that ran, and other tabs are left alone.
    await onSignInTabLoaded(50, signInPage);
    await onSignInTabLoaded(50, callback);
    await onSignInTabLoaded(50, undefined);
    await onSignInTabLoaded(12, `${callback}?code=a`);
    expect(opened[0]?.url).toBe(signInPage);

    await onSignInTabLoaded(50, `${callback}?code=a`);
    expect(opened[0]?.url).toBe(`${callback}?code=a`);
    vi.mocked(fakeBrowser.tabs.update).mockClear();
    await onSignInTabLoaded(50, `${callback}?code=a`);
    expect(fakeBrowser.tabs.update).not.toHaveBeenCalled();
    expect(await loadSignInState()).toBe('waiting');
  });

  it('stops waiting when the reader closes the sign-in tab, and replaces an earlier try', async () => {
    await openSignIn(7);
    await openSignIn(7);
    expect(opened.map((tab) => tab.id)).toEqual([51]);
    expect(rules.map((rule) => rule.condition.tabIds)).toEqual([[51]]);
    // The first tab's end is not the end of this sign-in.
    await onSignInTabRemoved(50);
    expect(await loadSignInState()).toBe('waiting');
    await onSignInTabRemoved(51);
    expect(await loadSignInState()).toBe('idle');
    expect(rules).toEqual([]);
  });
});

describe('taking back the access after disconnecting', () => {
  it('leaves 127.0.0.1 to a reader who has a model in Ollama', async () => {
    await dropChatGptAccess();
    expect(fakeBrowser.permissions.remove).toHaveBeenLastCalledWith({ origins: CHATGPT_ORIGINS });
    await updateSettings({ ollamaModel: 'qwen3.5:4b' });
    await dropChatGptAccess();
    expect(fakeBrowser.permissions.remove).toHaveBeenLastCalledWith({
      origins: ['https://auth.openai.com/*', 'https://api.openai.com/*'],
    });
  });
});
