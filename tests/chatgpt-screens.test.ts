// The screens that only exist with ChatGPT: its part of Settings, and the reading view at the plan's limit.

import { act, createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PrivacySection } from '@/entrypoints/sidepanel/components/PrivacySection';
import { SettingsView } from '@/entrypoints/sidepanel/views/SettingsView';
import { ReaderView } from '@/entrypoints/sidepanel/views/ReaderView';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
import { LOCAL_MODELS } from '@/lib/local/models';
import { keepSignIn, loadChatGpt } from '@/lib/providers/chatgpt-session';
import { allowCloudSite } from '@/lib/settings/cloud-sites';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { loadSettings } from '@/lib/settings/storage';
import { click, render } from './render-hook';

vi.mock('@/lib/extract/read-page', async (original) => ({
  ...(await original<typeof import('@/lib/extract/read-page')>()),
  findTab: async () => ({ id: 7, active: true, url: 'https://nos.nl/artikel/1' }),
  readPage: async () => ({
    ok: true,
    list: false,
    article: {
      source: 'page', title: 'Brug dicht', url: 'https://nos.nl/artikel/1', siteName: null, lang: 'nl', tabId: 7,
      blocks: [{ kind: 'paragraph', text: 'De brug is dicht en dat blijft in de zomer zo.' }],
    },
  }),
}));
const simplification = vi.hoisted(() => ({
  states: { 0: { status: 'error', message: 'You reached your ChatGPT usage limit.', link: 'usage' } },
  indices: [0],
  provider: { id: 'chatgpt', label: 'OpenAI', sendsTextOffDevice: true },
  paused: false,
  sent: { characters: 0, requests: 0 },
  prioritize: () => {},
  retryFailed: () => {},
}));
vi.mock('@/entrypoints/sidepanel/hooks/useSimplification', () => ({ useSimplification: () => simplification }));
vi.mock('@/entrypoints/sidepanel/hooks/usePhraseHelp', () => ({ usePhraseHelp: () => ({ available: false }) }));
vi.mock('@/entrypoints/sidepanel/hooks/usePageCards', () => ({
  usePageCards: () => ({ available: false, status: { kind: 'off' }, start: () => {}, stop: () => {} }),
}));

const settings: Settings = { ...DEFAULT_SETTINGS, provider: 'chatgpt', readerTipSeen: true };
const connection = { id: '1', ended: false, firstUse: false };
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
async function show(child: ReactNode) {
  const page = await render(createElement(UiTextProvider, { language: 'en', children: child }));
  await settle();
  return page;
}
const button = (container: Element, name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name) as unknown as Element;

beforeEach(() => {
  fakeBrowser.reset();
  Object.assign(fakeBrowser, {
    runtime: { ...fakeBrowser.runtime, getManifest: () => ({ host_permissions: ['https://openrouter.ai/*'] }) },
    permissions: {
      ...fakeBrowser.permissions,
      getAll: async () => ({ origins: ['https://auth.openai.com/*', 'https://nos.nl/*'] }),
      contains: async () => false,
      remove: vi.fn(async () => true),
      onAdded: { addListener: () => {}, removeListener: () => {} },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
    },
  });
});

describe('ChatGPT in Settings', () => {
  const view = (chatGpt = connection) => createElement(SettingsView, { settings, apiKey: '', chatGpt, localModels: [] });

  it('shows the connection and the requests, and no money', async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await fakeBrowser.storage.local.set({
      spend: { month, costUsd: 0, requests: 0, inputTokens: 0, outputTokens: 0, requestsWithoutCost: 0, planRequests: 214 },
    });
    const page = await show(view());
    const text = page.container.textContent ?? '';
    expect(text).toContain('Connected with ChatGPT');
    expect(text).toContain('Model: GPT-6 Luna.');
    expect(text).toContain('ReadDial sent 214 requests this month.');
    expect(text).not.toContain('Monthly budget');
    expect(text).not.toContain('API key');
    expect(text).toContain('Max paragraphs per page');
  });

  it('disconnects here and at OpenAI, and gives the access back', async () => {
    await keepSignIn('client-1', { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    const revoke = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', revoke);
    const page = await show(view());
    await click(button(page.container, 'Disconnect'));
    await settle();
    vi.unstubAllGlobals();
    expect(revoke).toHaveBeenCalledTimes(1);
    expect((await loadChatGpt()).id).toBe('');
    expect(fakeBrowser.permissions.remove).toHaveBeenCalled();
  });

  it('offers to connect when it is not connected', async () => {
    const page = await show(view({ id: '', ended: false, firstUse: false }));
    expect(button(page.container, 'Continue with ChatGPT')).toBeDefined();
    expect(button(page.container, 'Disconnect')).toBeUndefined();
  });

  it('tells where the text goes, and keeps the sites of each cloud apart', async () => {
    await allowCloudSite('openrouter', 'https://www.ad.nl');
    const page = await show(createElement(PrivacySection, { settings, hasKey: false, hasChatGpt: true, localModels: [] }));
    const text = page.container.textContent ?? '';
    expect(text).toContain('go to OpenAI');
    expect(text).toContain('Your ChatGPT sign-in key.');
    expect(text).toContain('Sites allowed to send text to ChatGPTNone yet.');
    expect(text).toContain('Sites allowed to send text to OpenRouterwww.ad.nl');
    // OpenAI's addresses were allowed for signing in: they are no sites to read.
    expect(text).toContain('nos.nl');
    expect(text).not.toContain('auth.openai.com');
  });
});

describe('reading with ChatGPT', () => {
  it('says at the limit what to do, and offers a model that is here already', async () => {
    const page = await show(
      createElement(ReaderView, {
        settings,
        credential: '1',
        cloudReady: true,
        chatGpt: connection,
        localModels: [LOCAL_MODELS[1].id],
        setupComplete: true,
        onOpenSettings: () => {},
      }),
    );
    const notice = page.container.querySelector('.error-notice') as Element;
    expect(notice.textContent).toContain('You reached your ChatGPT usage limit. ReadDial stopped;');
    // Said once, not again above every paragraph.
    expect(page.container.querySelectorAll('.error-notice')).toHaveLength(1);
    expect(page.container.textContent).toContain('De brug is dicht');
    expect(notice.querySelector('a')?.getAttribute('href')).toBe('https://chatgpt.com/settings/usage');
    await click(button(notice, 'Go on with the model on this computer'));
    await vi.waitFor(async () =>
      expect(await loadSettings()).toMatchObject({ provider: 'webllm', localModel: LOCAL_MODELS[1].id }),
    );
    await page.unmount();
  });
});
