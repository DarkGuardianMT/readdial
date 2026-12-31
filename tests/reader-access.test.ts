// What the panel says when Chrome does not let ReadDial read the page in its tab.

import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ReaderView } from '@/entrypoints/sidepanel/views/ReaderView';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
import type { ReadPageResult } from '@/lib/extract/types';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { render, type Rendered } from './render-hook';

const tab = { id: 7, active: true, url: 'https://nos.nl/artikel/1' as string | undefined };
let answer: ReadPageResult;
vi.mock('@/lib/extract/read-page', async (original) => ({
  ...(await original<typeof import('@/lib/extract/read-page')>()),
  findTab: async () => ({ ...tab }),
  readPage: async () => answer,
}));
const nothing = { states: {}, indices: [], provider: null, paused: false, sent: { characters: 0, requests: 0 }, prioritize: () => {} };
vi.mock('@/entrypoints/sidepanel/hooks/useSimplification', () => ({ useSimplification: () => nothing }));
vi.mock('@/entrypoints/sidepanel/hooks/usePhraseHelp', () => ({ usePhraseHelp: () => ({ available: false }) }));
vi.mock('@/entrypoints/sidepanel/hooks/usePageCards', () => ({
  usePageCards: () => ({ available: false, status: { kind: 'off' }, start: () => {}, stop: () => {} }),
}));
vi.mock('@/entrypoints/sidepanel/hooks/useLocalModel', () => ({ useEngineStatus: () => ({ kind: 'idle' }), useSpeedSamples: () => [] }));

const article: ReadPageResult = {
  ok: true,
  list: false,
  article: {
    source: 'page', title: 'Brug dicht', url: 'https://www.nos.nl/artikel/1', siteName: null, lang: 'nl', tabId: 7,
    blocks: [{ kind: 'paragraph', text: 'De brug is dicht en dat blijft in de zomer zo.' }],
  },
};
const refused: ReadPageResult = { ok: false, error: 'no-access', detail: 'Cannot access contents of the page.' };

const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

async function show(settings: Partial<Settings> = {}): Promise<Rendered> {
  const all: Settings = { ...DEFAULT_SETTINGS, provider: 'webllm', readerTipSeen: true, ...settings };
  const page = await render(
    createElement(UiTextProvider, {
      language: 'en',
      children: createElement(ReaderView, { settings: all, credential: '', cloudReady: false, chatGpt: { id: '', ended: false, firstUse: false }, localModels: [], setupComplete: true, onOpenSettings: () => {} }),
    }),
  );
  await wait(0);
  return page;
}

/** The tab finished loading a page; the panel looks at it a moment later. */
async function pageLoaded(url: string | undefined) {
  tab.url = url;
  await act(async () => void (await fakeBrowser.tabs.onUpdated.trigger(7, { status: 'complete' }, tab as never)));
  await wait(750);
}

const text = (page: Rendered) => page.container.textContent ?? '';
const buttons = (page: Rendered) => [...page.container.querySelectorAll('button')].map((button) => button.textContent);

beforeEach(() => {
  fakeBrowser.reset();
  tab.url = 'https://nos.nl/artikel/1';
  answer = article;
});
afterEach(() => vi.unstubAllGlobals());

describe('a page ReadDial may not read', () => {
  it('offers no "Read this page", which could not work, and says what to click', async () => {
    answer = refused;
    const page = await show();
    expect(buttons(page)).toEqual(['Paste text']);
    expect(text(page)).toContain('Click the ReadDial button in the toolbar, then Simplify this page.');
    await page.unmount();
  });

  it('names only the toolbar button when that opens the side panel itself', async () => {
    answer = refused;
    const page = await show({ toolbarOpens: 'panel' });
    expect(text(page)).toContain('Click the ReadDial button in the toolbar.');
    expect(text(page)).not.toContain('Open side panel');
    await page.unmount();
  });

  it('keeps "Read this page" on a list of articles, until the tab goes to another site', async () => {
    answer = { ...article, list: true };
    const page = await show();
    expect(buttons(page)).toContain('Read this page');
    await pageLoaded(undefined);
    expect(buttons(page)).toEqual(['Paste text']);
    expect(text(page)).not.toContain('list of articles');
    await page.unmount();
  });
});

describe('the tab goes to another site while an article is shown', () => {
  it('keeps the article and says where it is from, until the new page is read', async () => {
    const page = await show();
    expect(text(page)).not.toContain('Another page opened');
    await pageLoaded(undefined);
    expect(text(page)).toContain('Another page opened in this tab. The article below is from nos.nl.');
    expect(text(page)).toContain('Brug dicht');
    expect(buttons(page)).not.toContain('Read the page again');

    // Back on the article's own page, with access again.
    await pageLoaded('https://www.nos.nl/artikel/1');
    expect(text(page)).not.toContain('Another page opened');
    expect(buttons(page)).toContain('Read the page again');
    await page.unmount();
  });
});
