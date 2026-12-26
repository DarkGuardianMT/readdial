import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { SetupChoice } from '@/entrypoints/sidepanel/components/SetupChoice';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
import { LOCAL_MODELS, type LocalModelId } from '@/lib/local/models';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { loadSettings } from '@/lib/settings/storage';
import { click, render } from './render-hook';

// The local model's state, as the hidden page reports it.
const engine = vi.hoisted(() => ({ status: { kind: 'idle' } as Record<string, unknown> }));
vi.mock('@/entrypoints/sidepanel/hooks/useLocalModel', async (original) => ({
  ...(await original<object>()),
  useEngineStatus: () => engine.status,
}));

const [BIG, SMALL] = LOCAL_MODELS;

function setup(patch: Partial<Settings>, apiKey = '', localModels: LocalModelId[] = []) {
  return createElement(UiTextProvider, {
    language: 'en',
    children: createElement(SetupChoice, {
      settings: { ...DEFAULT_SETTINGS, ...patch },
      apiKey,
      localModels,
      onOpenSettings: () => {},
    }),
  });
}

const heading = (container: Element) => container.querySelector('h2')?.textContent;

beforeEach(() => {
  fakeBrowser.reset();
  engine.status = { kind: 'idle' };
});
afterEach(() => vi.unstubAllGlobals());

describe('setup', () => {
  it('starts with the welcome on a new install', async () => {
    const page = await render(setup({}));
    expect(heading(page.container)).toBe('Welcome to ReadDial');
    expect(page.container.textContent).toContain('Step 1 of 4');
  });

  it('does not start again when a finished reader picks a model in Settings that is not downloaded', async () => {
    const page = await render(setup({ readerTipSeen: true, localModel: SMALL.id }, '', [BIG.id]));
    expect(heading(page.container)).toBe('Download the local model');
    expect(page.container.textContent).toContain('You chose Qwen3.5 2B, and it is not on this computer yet.');
    expect(page.container.textContent).not.toContain('Step');
  });

  it('asks a finished reader who picks the cloud only to connect', async () => {
    const page = await render(setup({ readerTipSeen: true, provider: 'openrouter' }, '', [BIG.id]));
    expect(heading(page.container)).toBe('Connect OpenRouter');
    expect(page.container.textContent).toContain('OpenRouter is not connected yet');
  });

  it('asks to connect also while the local model is still loading, and offers the way back to it', async () => {
    engine.status = { kind: 'loading', model: BIG.id, progress: 0.5 };
    const page = await render(setup({ readerTipSeen: true, provider: 'openrouter' }, '', [BIG.id]));
    expect(heading(page.container)).toBe('Connect OpenRouter');
    const goOn = [...page.container.querySelectorAll('button')].find((b) => b.textContent === 'Go on with Qwen3.5 4B');
    await click(goOn as unknown as Element);
    await vi.waitFor(async () => expect(await loadSettings()).toMatchObject({ provider: 'webllm', localModel: BIG.id }));
  });

  it('goes straight to a download that is running', async () => {
    engine.status = { kind: 'downloading', model: BIG.id, progress: 0.4 };
    const page = await render(setup({}));
    expect(heading(page.container)).toBe('Download the local model');
  });

  it('goes on at the model step when setup was left there', async () => {
    const page = await render(setup({ provider: 'openrouter' }));
    expect(heading(page.container)).toBe('Connect OpenRouter');
    expect(page.container.textContent).toContain('Step 3 of 4');
  });

  it('follows a provider picked in Settings meanwhile, and keeps its step otherwise', async () => {
    const page = await render(setup({}));
    const next = [...page.container.querySelectorAll('button')].find((button) => button.textContent === 'Next');
    await click(next as unknown as Element);
    await page.rerender(setup({ levels: { nl: 'A2', en: 'A2' } }));
    expect(heading(page.container)).toBe('Choose how ReadDial simplifies text');
    await page.rerender(setup({ provider: 'openrouter' }));
    expect(heading(page.container)).toBe('Connect OpenRouter');
    await page.rerender(setup({ provider: 'webllm' }));
    expect(heading(page.container)).toBe('Download the local model');
  });
});
