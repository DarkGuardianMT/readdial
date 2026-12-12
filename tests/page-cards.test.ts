import { describe, expect, it } from 'vitest';
import { cardContent, cardHelp } from '@/entrypoints/sidepanel/hooks/usePageCards';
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
      help: null,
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

describe('cardHelp', () => {
  const text = 'De regeling hangt af van je inkomen.';
  const phrase = {
    parts: ['hangt', 'af'],
    lemma: 'afhangen van',
    meaning: '-e bağlı olmak',
    explanation: 'Gelirine bağlı.',
    tokens: [2, 3],
    spans: [
      { start: 12, end: 17 },
      { start: 18, end: 20 },
    ],
  };

  it('underlines the phrases and opens the one that was clicked', () => {
    const help = cardHelp(text, { status: 'done', phrases: [phrase] }, { offset: 18, word: 'af', asked: true }, 'tr', undefined);
    expect(help).toMatchObject({
      phrases: [[{ start: 12, end: 17 }, { start: 18, end: 20 }]],
      active: 0,
      looking: false,
      details: { words: 'hangt af', lemma: 'afhangen van', meaning: '-e bağlı olmak', explanation: 'Gelirine bağlı.' },
      sentenceRange: { start: 0, end: text.length },
    });
  });

  it('waits while looking up, then says when nothing was found', () => {
    const click = { offset: 24, word: 'inkomen', asked: true };
    expect(cardHelp(text, { status: 'loading', phrases: [] }, click, 'tr', undefined)).toMatchObject({ looking: true });
    expect(cardHelp(text, { status: 'done', phrases: [phrase] }, click, 'tr', undefined).message).toBe(
      'No explanation was found for “inkomen”.',
    );
    // Not yet asked about this word: no verdict, a second lookup follows.
    expect(cardHelp(text, { status: 'done', phrases: [phrase] }, { ...click, asked: false }, 'tr', undefined).message).toBeUndefined();
  });

  it('passes on the sentence translation and errors', () => {
    const click = { offset: 3, word: 'regeling', asked: true };
    expect(cardHelp(text, undefined, click, 'tr', { status: 'done', text: 'Düzenleme gelirine bağlı.' }).sentence).toEqual({
      text: 'Düzenleme gelirine bağlı.',
    });
    expect(cardHelp(text, undefined, click, 'tr', { status: 'translating' }).sentence).toEqual({
      progress: 'Translating the sentence…',
    });
    expect(cardHelp(text, { status: 'error', phrases: [], message: 'Too slow.' }, click, 'tr', undefined).message).toBe('Too slow.');
  });
});

describe('page card messages', () => {
  it('accepts only well-formed messages', () => {
    expect(isPageToPanel({ type: 'open', index: 3 })).toBe(true);
    expect(isPageToPanel({ type: 'open', index: 'x' })).toBe(false);
    expect(isPageToPanel({ type: 'ready', found: 2 })).toBe(true);
    expect(isPageToPanel({ type: 'word', index: 2, offset: 14 })).toBe(true);
    expect(isPageToPanel({ type: 'word', index: 2 })).toBe(false);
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

describe('startNow', () => {
  it('starts a paragraph the reader asked for at once, as a "user" request', async () => {
    const calls: string[] = [];
    const resolvers: ((text: string) => void)[] = [];
    const queue = startSimplifyQueue({
      texts: ['a', 'b', 'c', 'd'],
      indices: [0, 1, 2, 3],
      concurrency: 1,
      run: (text, _signal, _onText, priority) =>
        new Promise((resolve) => {
          calls.push(`${text}:${priority}`);
          resolvers.push(resolve);
        }),
      onChange: () => {},
    });
    queue.startNow(3);
    expect(calls).toEqual(['a:background', 'd:user']);
    // Already started: a second click changes nothing.
    queue.startNow(3);
    queue.startNow(0);
    expect(calls).toHaveLength(2);
    resolvers[1]?.('D');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Still one at a time in the background: "b" waits for "a".
    expect(calls).toEqual(['a:background', 'd:user']);
    resolvers[0]?.('A');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(['a:background', 'd:user', 'b:background']);
  });
});

describe('textElements', () => {
  it('finds paragraphs written as divs but not the divs around them', async () => {
    const { parseHTML } = await import('linkedom');
    const { textElements } = await import('@/lib/page-cards/elements');
    const { document } = parseHTML(`<html><body>
      <div class="article">
        <div class="text">Utrecht - Het duurt nog een maand <a href="#">extra</a>.</div>
        <div class="text"><strong>Ook</strong> de knip blijft.</div>
        <p>Een gewone alinea.</p>
        <ul><li>Een punt</li></ul>
        <div class="empty"> </div>
      </div></body></html>`);
    const texts = textElements(document.body as unknown as Element).map((element) => element.textContent?.trim());
    expect(texts).toEqual(['Utrecht - Het duurt nog een maand extra.', 'Ook de knip blijft.', 'Een gewone alinea.', 'Een punt']);
  });
});
