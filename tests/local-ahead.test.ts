// The side panel with the local model: it works a few paragraphs ahead of the
// reader, who may read in the panel or on the page itself (scrolling there, or
// opening a paragraph's card).

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { useSimplification } from '@/entrypoints/sidepanel/hooks/useSimplification';
import type { Article } from '@/lib/extract/types';
import type { ChatMessage } from '@/lib/providers/types';
import { DEFAULT_SETTINGS, readingSettings } from '@/lib/settings/schema';
import { LOCAL_AHEAD_PARAGRAPHS } from '@/lib/simplify/queue';
import { renderHook } from './render-hook';

const asked: number[] = [];
vi.mock('@/lib/local/panel-model', () => ({
  panelModel: {
    chat: async (_model: string, messages: ChatMessage[]) => {
      const text = messages.map((message) => message.content).join('\n');
      asked.push(Number(/Deel (\d+)\./.exec(text.slice(text.lastIndexOf('Deel ')))?.[1]));
      return { text: `${BASE} Dat is goed nieuws.`, model: 'local' };
    },
  },
}));

const BASE = 'De gemeente sluit de weg in de zomer af, omdat de brug gerepareerd moet worden';
const PARAGRAPHS = 30;
const article: Article = {
  source: 'page',
  title: 'Brug dicht',
  url: 'https://www.nos.nl/artikel/1',
  siteName: null,
  lang: 'nl',
  blocks: Array.from({ length: PARAGRAPHS }, (_, n) => ({ kind: 'paragraph' as const, text: `${BASE}. Deel ${n}.` })),
};
const settings = readingSettings({ ...DEFAULT_SETTINGS, provider: 'webllm' }, 'nl');

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
async function settled() {
  for (let i = 0; i < 20; i++) await settle();
}

beforeEach(() => {
  fakeBrowser.reset();
  asked.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const renderPanel = () => renderHook(() => useSimplification(article, settings, '', true), undefined);

describe('the local model ahead of the reader in the side panel', () => {
  it('has no page limit, but stops a few paragraphs ahead', async () => {
    const panel = await renderPanel();
    await settled();
    expect(panel.current().indices).toHaveLength(PARAGRAPHS);
    expect([...asked].sort((a, b) => a - b)).toEqual([...Array(LOCAL_AHEAD_PARAGRAPHS).keys()]);
    expect(panel.current().states[LOCAL_AHEAD_PARAGRAPHS]).toEqual({ status: 'waiting' });
    await panel.unmount();
  });

  it('goes on when the reader scrolls on the page, not only in the panel', async () => {
    const panel = await renderPanel();
    await settled();
    act(() => panel.current().reach(8));
    await settled();
    expect(asked).toHaveLength(9 + LOCAL_AHEAD_PARAGRAPHS);
    expect(panel.current().states[8 + LOCAL_AHEAD_PARAGRAPHS]).toMatchObject({ status: 'done' });
    expect(panel.current().states[9 + LOCAL_AHEAD_PARAGRAPHS]).toEqual({ status: 'waiting' });
    await panel.unmount();
  });

  it('goes on after a paragraph the reader opened, without scrolling', async () => {
    const panel = await renderPanel();
    await settled();
    // A card on the page for paragraph 12, which was still waiting.
    act(() => panel.current().focus(12));
    await settled();
    expect(asked[LOCAL_AHEAD_PARAGRAPHS]).toBe(12);
    expect(asked).toHaveLength(Math.min(PARAGRAPHS, 13 + LOCAL_AHEAD_PARAGRAPHS));
    await panel.unmount();
  });
});
