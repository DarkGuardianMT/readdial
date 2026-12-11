import { describe, expect, it } from 'vitest';
import { cardContent } from '@/entrypoints/sidepanel/hooks/usePageCards';
import { matchBlocks } from '@/lib/page-cards/match';
import { isPageToPanel, isPanelToPage } from '@/lib/page-cards/protocol';
import { startSimplifyQueue } from '@/lib/simplify/queue';
import type { ChatProvider } from '@/lib/providers/types';

describe('matchBlocks', () => {
  const blocks = [
    { index: 1, text: 'De dijk brak in 1953 door bij een zware storm.' },
    { index: 3, text: 'Het water kwam tot aan de daken van de huizen in het dorp.' },
  ];

  it('finds the page elements that hold the paragraphs, in page order', () => {
    const page = ['Menu', 'De  dijk brak in 1953\ndoor bij een zware storm.', 'Advertentie', 'Het water kwam tot aan de daken van de huizen in het dorp.'];
    expect(matchBlocks(blocks, page)).toEqual([-1, 1, -1, 3]);
  });

  it('ignores footnote markers and accepts a paragraph whose end differs', () => {
    const page = ['De dijk brak in 1953[1] door bij een zware storm.', 'Het water kwam tot aan de daken van de huizen in het dorp. Deel dit artikel'];
    expect(matchBlocks(blocks, page)).toEqual([1, 3]);
  });

  it('matches each paragraph to one element only', () => {
    const page = ['De dijk brak in 1953 door bij een zware storm.', 'De dijk brak in 1953 door bij een zware storm.'];
    expect(matchBlocks(blocks, page)).toEqual([1, -1]);
  });

  it('does not guess for short texts', () => {
    expect(matchBlocks([{ index: 0, text: 'Kort stukje tekst.' }], ['Kort stukje tekst. En meer.'])).toEqual([-1]);
  });
});

describe('cardContent', () => {
  const provider = { id: 'webllm', label: 'Local', sendsTextOffDevice: false, chat: async () => ({ text: '', model: 'local' }) } as ChatProvider;
  const settings = { targetLanguage: 'nl', limits: { maxParagraphsPerPage: 40, maxCharsPerRequest: 2000 } } as never;

  it('says why nothing is simplified', () => {
    expect(cardContent(1, 'x', { states: {}, indices: [], provider: null }, settings, 'Allow it first.')).toEqual({
      kind: 'not-simplified',
      reason: 'Allow it first.',
    });
    expect(cardContent(50, 'x', { states: {}, indices: [1], provider }, settings, null)).toMatchObject({
      kind: 'not-simplified',
      reason: expect.stringContaining('first 40 paragraphs'),
    });
  });

  it('shows the simplified text with its number warning', () => {
    const states = { 1: { status: 'done' as const, text: 'In 1935 brak de dijk.' } };
    expect(cardContent(1, 'In 1953 brak de dijk.', { states, indices: [1], provider }, settings, null)).toEqual({
      kind: 'done',
      text: 'In 1935 brak de dijk.',
      lang: 'nl',
      changedNumbers: ['1935'],
    });
  });

  it('waits, and passes errors on', () => {
    expect(cardContent(1, 'x', { states: { 1: { status: 'working' } }, indices: [1], provider }, settings, null)).toEqual({
      kind: 'waiting',
    });
    expect(
      cardContent(1, 'x', { states: { 1: { status: 'error', message: 'Too slow.' } }, indices: [1], provider }, settings, null),
    ).toEqual({ kind: 'error', message: 'Too slow.' });
  });
});

describe('page card messages', () => {
  it('accepts only well-formed messages', () => {
    expect(isPageToPanel({ type: 'open', index: 3 })).toBe(true);
    expect(isPageToPanel({ type: 'open', index: 'x' })).toBe(false);
    expect(isPageToPanel({ type: 'ready', found: 2 })).toBe(true);
    expect(isPageToPanel({ type: 'other' })).toBe(false);
    expect(isPanelToPage({ type: 'init', url: 'https://a.nl/', blocks: [] })).toBe(true);
    expect(isPanelToPage({ type: 'card', index: 1.5 })).toBe(false);
    expect(isPanelToPage(null)).toBe(false);
  });
});

describe('moveToFront', () => {
  it('simplifies the paragraph of an open card next', async () => {
    const calls: string[] = [];
    const resolvers: ((text: string) => void)[] = [];
    const queue = startSimplifyQueue({
      texts: ['a', 'b', 'c', 'd', 'e'],
      indices: [0, 1, 2, 3, 4],
      concurrency: 1,
      run: (text) =>
        new Promise((resolve) => {
          calls.push(text);
          resolvers.push(resolve);
        }),
      onChange: () => {},
    });
    queue.moveToFront(4);
    resolvers[0]?.('A');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(['a', 'e']);
  });
});
