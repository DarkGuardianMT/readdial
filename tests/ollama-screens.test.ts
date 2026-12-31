// The screens that only exist with Ollama: connecting it in setup and in
// Settings, opening its model, and the reading view when it is closed.

import { act, createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PrivacySection } from '@/entrypoints/sidepanel/components/PrivacySection';
import { ReadyStep } from '@/entrypoints/sidepanel/components/ReadyStep';
import { SetupChoice } from '@/entrypoints/sidepanel/components/SetupChoice';
import { ReaderView } from '@/entrypoints/sidepanel/views/ReaderView';
import { SettingsView } from '@/entrypoints/sidepanel/views/SettingsView';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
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
  states: { 0: { status: 'error', message: 'Could not reach Ollama. Open Ollama, then try again.', sayOnce: true } },
  indices: [0],
  provider: { id: 'ollama', label: 'Ollama (qwen3.5:4b)', sendsTextOffDevice: false },
  paused: false,
  sent: { characters: 0, requests: 0 },
  prioritize: () => {},
  retryFailed: vi.fn(),
}));
vi.mock('@/entrypoints/sidepanel/hooks/useSimplification', () => ({ useSimplification: () => simplification }));
vi.mock('@/entrypoints/sidepanel/hooks/usePhraseHelp', () => ({ usePhraseHelp: () => ({ available: false }) }));
vi.mock('@/entrypoints/sidepanel/hooks/usePageCards', () => ({
  usePageCards: () => ({ available: false, status: { kind: 'off' }, start: () => {}, stop: () => {} }),
}));

const TAGS = {
  models: [
    { name: 'gemma4:4b', size: 2.8e9, capabilities: ['completion'] },
    { name: 'gpt-oss:120b-cloud', size: 400, capabilities: ['completion'], remote_host: 'https://ollama.com' },
    { name: 'qwen3.5:4b', size: 3.3e9, capabilities: ['completion'] },
  ],
};
/** What Ollama does; the chat request answers with the last word. */
const ollama = { running: true, allows: true, tags: TAGS as { models: unknown[] }, chat: 'ok' as 'ok' | 'memory' };
const asked: string[] = [];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fakeFetch = async (input: string | URL | Request) => {
  const url = String(input);
  asked.push(url);
  if (!url.startsWith('http://127.0.0.1:11434/')) throw new Error(`Not Ollama: ${url}`);
  if (!ollama.running) throw new TypeError('Failed to fetch');
  if (url.endsWith('/api/tags')) return json(200, ollama.tags);
  if (!ollama.allows) return new Response('', { status: 403 });
  if (url.endsWith('/api/show')) return json(400, { error: 'model is required' });
  if (ollama.chat === 'memory') return json(500, { error: 'model requires more system memory' });
  return json(200, { message: { content: 'OK' }, done: true, done_reason: 'stop' });
};

const access = { allowed: false, answer: true, os: 'win' };
const settings: Settings = { ...DEFAULT_SETTINGS, provider: 'ollama', ollamaModel: 'qwen3.5:4b', readerTipSeen: true };
const none = { id: '', ended: false, firstUse: false };
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
async function show(child: ReactNode) {
  const page = await render(createElement(UiTextProvider, { language: 'en', children: child }));
  await settle();
  return page;
}
const button = (container: Element, name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name) as unknown as Element;
async function press(container: Element, name: string) {
  await click(button(container, name));
  await settle();
}
const text = (page: { container: Element }) => page.container.textContent ?? '';

const setup = (patch: Partial<Settings> = {}) =>
  createElement(SetupChoice, {
    settings: { ...DEFAULT_SETTINGS, ...patch },
    cloudReady: false,
    chatGpt: none,
    chooseAgain: true,
    localModels: [],
    onOpenSettings: () => {},
  });
const connectStep = async () => {
  const page = await show(setup());
  await click(page.container.querySelector('.ollama-row'));
  await settle();
  return page;
};

beforeEach(() => {
  fakeBrowser.reset();
  Object.assign(ollama, { running: true, allows: true, tags: TAGS, chat: 'ok' });
  Object.assign(access, { allowed: false, answer: true, os: 'win' });
  asked.length = 0;
  Object.assign(fakeBrowser, {
    runtime: {
      ...fakeBrowser.runtime,
      getManifest: () => ({ host_permissions: ['https://openrouter.ai/*'] }),
      getPlatformInfo: async () => ({ os: access.os }),
      getURL: () => 'chrome-extension://abcdefgh/',
    },
    permissions: {
      ...fakeBrowser.permissions,
      getAll: async () => ({ origins: ['http://127.0.0.1/*', 'https://nos.nl/*'] }),
      contains: async () => access.allowed,
      request: vi.fn(async () => (access.allowed = access.answer)),
      onAdded: { addListener: () => {}, removeListener: () => {} },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
    },
  });
  vi.stubGlobal('fetch', fakeFetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('connecting Ollama in setup', () => {
  it('is a quiet line below the three ways, and chooses nothing yet', async () => {
    const page = await show(setup());
    expect(page.container.querySelectorAll('.setup-option')).toHaveLength(3);
    await click(page.container.querySelector('.ollama-row'));
    await settle();
    expect(page.container.querySelector('h2')?.textContent).toBe('Connect Ollama');
    expect((await loadSettings()).provider).toBe(DEFAULT_SETTINGS.provider);
    // Nothing is asked of the computer before the reader's click.
    expect(asked).toEqual([]);
  });

  it('asks Chrome once, then lists the models of this computer and uses the one picked', async () => {
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: ['http://127.0.0.1/*'] });
    expect(page.container.querySelector('h2')?.textContent).toBe('Choose a model');
    const names = [...page.container.querySelectorAll('.ollama-model')].map((model) => model.textContent);
    expect(names).toEqual(['gemma4:4b2.8 GB', 'qwen3.5:4b3.3 GB']);
    expect(text(page)).not.toContain('120b');
    // The one ReadDial was tried with is chosen first.
    await press(page.container, 'Use this model');
    expect(await loadSettings()).toMatchObject({ provider: 'ollama', ollamaModel: 'qwen3.5:4b' });
  });

  it('stays where it was when Chrome’s question is refused', async () => {
    access.answer = false;
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(button(page.container, 'Connect Ollama')).toBeDefined();
    expect(asked).toEqual([]);
  });

  it('says that Ollama is closed, and goes on when it is open', async () => {
    ollama.running = false;
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(text(page)).toContain('Ollama was not found. Open Ollama, then try again.');
    ollama.running = true;
    await press(page.container, 'Try again');
    expect(text(page)).toContain('Connected to Ollama');
  });

  it('shows the command for this extension when Ollama refuses it', async () => {
    ollama.allows = false;
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(text(page)).toContain('Ollama is open, but does not let ReadDial in.');
    expect(page.container.querySelector('.command code')?.textContent).toBe('setx OLLAMA_ORIGINS "chrome-extension://abcdefgh"');
    const copied = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText: copied } });
    await press(page.container.querySelector('.command') as Element, 'Copy');
    expect(copied).toHaveBeenCalledWith('setx OLLAMA_ORIGINS "chrome-extension://abcdefgh"');
    expect(button(page.container, 'Copied')).toBeDefined();
  });

  it('gives Linux the setting itself, with Ollama’s own page about it', async () => {
    access.os = 'linux';
    ollama.allows = false;
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(page.container.querySelector('.command code')?.textContent).toBe('OLLAMA_ORIGINS=chrome-extension://abcdefgh');
    expect(page.container.querySelector('a[href^="https://docs.ollama.com/faq"]')).not.toBeNull();
  });

  it('says which model to download when only cloud models are there', async () => {
    ollama.tags = { models: [TAGS.models[1]] };
    const page = await connectStep();
    await press(page.container, 'Connect Ollama');
    expect(text(page)).toContain('Ollama has no model that can be used yet.');
    expect(page.container.querySelector('.command code')?.textContent).toBe('ollama pull qwen3.5:4b');
    expect(button(page.container, 'Use this model')).toBeUndefined();
  });
});

describe('the last step of setup with Ollama', () => {
  const ready = () =>
    createElement(ReadyStep, { settings, credential: '', afterSetup: true, step: { n: 4, total: 4 }, onChooseOther: () => {} });

  it('opens the model and says when it is ready', async () => {
    access.allowed = true;
    const page = await show(ready());
    expect(asked.some((url) => url.endsWith('/api/chat'))).toBe(true);
    expect(text(page)).toContain('qwen3.5:4b is ready on this computer.');
    expect(text(page)).not.toContain('Qwen3.5 4B');
  });

  it('says that a model may be too big, and still lets the reader start', async () => {
    access.allowed = true;
    ollama.chat = 'memory';
    const page = await show(ready());
    expect(text(page)).toContain('qwen3.5:4b could not be opened. It may not fit in memory');
    expect(button(page.container, 'Start reading')).toBeDefined();
    ollama.chat = 'ok';
    await press(page.container, 'Try again');
    expect(text(page)).toContain('qwen3.5:4b is ready on this computer.');
  });
});

describe('Ollama in Settings', () => {
  const view = (patch: Partial<Settings> = {}) =>
    createElement(SettingsView, { settings: { ...settings, ...patch }, apiKey: '', chatGpt: none, localModels: [] });

  it('shows the connection and the models, and no money', async () => {
    access.allowed = true;
    const page = await show(view());
    expect(text(page)).toContain('Connected to Ollama');
    expect(text(page)).toContain('qwen3.5:4b · 3.3 GB');
    expect(text(page)).not.toContain('120b');
    expect(text(page)).not.toContain('Monthly budget');
    expect(text(page)).not.toContain('API key');
    await press(page.container, 'Test connection');
    expect(text(page)).not.toContain('$');
  });

  it('does not show a model as chosen that is gone from Ollama', async () => {
    access.allowed = true;
    const page = await show(view({ ollamaModel: 'old:7b' }));
    expect(text(page)).not.toContain('old:7b');
    expect(button(page.container, 'Test connection')?.hasAttribute('disabled')).toBe(true);
  });

  it('says that the text stays here, and lists its address as no site to read', async () => {
    const page = await show(createElement(PrivacySection, { settings, hasKey: false, hasChatGpt: false, localModels: [] }));
    expect(text(page)).toContain('To Ollama on this computer (127.0.0.1).');
    expect(text(page)).toContain('nos.nl');
    expect(text(page).split('127.0.0.1')).toHaveLength(2);
  });
});

describe('reading with Ollama', () => {
  it('says once that Ollama is closed, keeps the original, and tries again', async () => {
    const page = await show(
      createElement(ReaderView, {
        settings,
        credential: '',
        cloudReady: false,
        chatGpt: none,
        localModels: [],
        setupComplete: true,
        onOpenSettings: () => {},
      }),
    );
    const notices = page.container.querySelectorAll('.error-notice');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.textContent).toContain('Could not reach Ollama. Open Ollama, then try again.');
    expect(text(page)).toContain('De brug is dicht');
    await click(notices[0]?.querySelector('button'));
    expect(simplification.retryFailed).toHaveBeenCalled();
    await page.unmount();
  });
});
