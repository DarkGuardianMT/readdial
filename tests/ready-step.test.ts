import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ReadyStep } from '@/entrypoints/sidepanel/components/ReadyStep';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
import { ProviderError } from '@/lib/providers/types';
import { OPENROUTER_CREDITS_URL } from '@/lib/providers/openrouter-urls';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { loadSettings } from '@/lib/settings/storage';
import { click, render } from './render-hook';

const chat = vi.fn();
vi.mock('@/lib/providers/guarded-provider', () => ({ createGuardedProvider: () => ({ chat }) }));
vi.mock('@/lib/providers/openrouter', () => ({ fetchOpenRouterKeyInfo: async () => null }));

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

function show(settings: Settings, afterSetup: boolean, onChooseOther = () => {}) {
  return render(
    createElement(UiTextProvider, {
      language: 'en',
      children: createElement(ReadyStep, { settings, credential: 'sk-test', afterSetup, step: { n: 4, total: 4 }, onChooseOther }),
    }),
  );
}

beforeEach(() => {
  fakeBrowser.reset();
  chat.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe('the last step of setup', () => {
  it('says the local model is ready, teaches the two clicks, and ends with "Start reading"', async () => {
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'webllm' }, true);
    const text = page.container.textContent ?? '';
    expect(text).toContain('Step 4 of 4');
    expect(text).toContain('Qwen3.5 4B is ready on this computer.');
    expect(text).toContain('Click a paragraph');
    expect(text).toContain('Click a word');
    expect(text).toContain('in Turkish');

    const start = [...page.container.querySelectorAll('button')].find((button) => button.textContent === 'Start reading');
    await click(start as unknown as Element);
    await settle();
    expect((await loadSettings()).readerTipSeen).toBe(true);
    expect(chat).not.toHaveBeenCalled();
  });

  it('tests a new cloud connection once and links to where to add credit when there is none', async () => {
    chat.mockRejectedValue(new ProviderError('credits', 'Payment required'));
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'openrouter', model: 'google/gemma-4-31b-it' }, true);
    await settle();
    expect(chat).toHaveBeenCalledTimes(1);
    expect(page.container.textContent).toContain('your OpenRouter account has no credit');
    expect(page.container.querySelector('a.credit-link')?.getAttribute('href')).toBe(OPENROUTER_CREDITS_URL);
  });

  it('shows a working connection', async () => {
    chat.mockResolvedValue({ text: 'OK', model: 'google/gemma-4-31b-it' });
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'openrouter', model: 'google/gemma-4-31b-it' }, true);
    await settle();
    expect(page.container.textContent).toContain('Connected to OpenRouter; a test request worked (google/gemma-4-31b-it');
    expect(page.container.querySelector('a.credit-link')).toBeNull();
  });

  it('says that the ChatGPT plan is used, and nothing about keys or credit', async () => {
    chat.mockResolvedValue({ text: 'OK', model: 'gpt-6-luna' });
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'chatgpt' }, true);
    await settle();
    expect(chat).toHaveBeenCalledTimes(1);
    const text = page.container.textContent ?? '';
    expect(text).toContain('You are using your ChatGPT plan.');
    expect(text).not.toContain('OpenRouter');
    expect(page.container.querySelector('a.credit-link')?.getAttribute('href')).toBe('https://chatgpt.com/settings/usage');
  });

  it('goes back to the choice when OpenAI does not allow this account', async () => {
    chat.mockRejectedValue(new ProviderError('plan-refused', 'x'));
    const chooseOther = vi.fn();
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'chatgpt' }, true, chooseOther);
    await settle();
    expect(page.container.textContent).toContain('Step 3 of 4');
    expect(page.container.textContent).toContain('OpenAI does not allow this with your account.');
    const buttons = [...page.container.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Choose another way']);
    await click(buttons[0] as unknown as Element);
    expect(chooseOther).toHaveBeenCalled();
  });

  it('sends nothing and has no step number for a reader who set up before this step existed', async () => {
    const page = await show({ ...DEFAULT_SETTINGS, provider: 'openrouter', model: 'google/gemma-4-31b-it' }, false);
    await settle();
    expect(chat).not.toHaveBeenCalled();
    expect(page.container.textContent).not.toContain('Step 4');
    expect(page.container.textContent).toContain('How to read with ReadDial');
  });
});
