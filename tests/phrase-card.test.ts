import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { PhraseHelp, PhraseState } from '@/entrypoints/sidepanel/hooks/usePhraseHelp';
import { SimplifiedParagraph } from '@/entrypoints/sidepanel/views/ReaderView';
import type { LocatedPhrase } from '@/lib/phrases/analyze';
import type { ParagraphState } from '@/lib/simplify/queue';
import { click, render } from './render-hook';

const ORIGINAL = 'De gemeente neemt de beslissing pas na de zomer, zei de wethouder.';
const SIMPLE = 'De gemeente beslist na de zomer.';

/** Phrase help that knows one phrase: "neemt ... beslissing" in the original. */
const phraseHelp: PhraseHelp = {
  available: true,
  sentences: null,
  analyze: () => undefined,
  opened: () => undefined,
  get: (text): PhraseState | undefined => {
    if (text !== ORIGINAL) return undefined;
    const phrase: LocatedPhrase = {
      parts: ['neemt', 'beslissing'],
      lemma: 'een beslissing nemen',
      meaning: 'karar vermek',
      explanation: 'Belediye kararı yazdan sonra verir.',
      spans: [
        { start: 12, end: 17 },
        { start: 21, end: 31 },
      ],
      tokens: [2, 4],
    };
    return { status: 'done', phrases: [phrase] };
  },
};

const paragraph = (state: ParagraphState) =>
  createElement(SimplifiedParagraph, {
    original: ORIGINAL,
    state,
    lang: 'nl',
    originalLang: 'nl',
    originalShown: false,
    helpLanguage: 'tr',
    phraseHelp,
    onToggleOriginal: () => undefined,
    onRetry: () => undefined,
    onStartNow: () => undefined,
  });

afterEach(() => {
  vi.unstubAllGlobals();
  fakeBrowser.reset();
});

describe('a phrase card on a paragraph that is still being simplified', () => {
  it('stays open when the simplified text arrives, and the text changes once it is closed', async () => {
    const page = await render(paragraph({ status: 'working' }));
    await click(page.container.querySelector('.phrase-part'));
    expect(page.container.querySelector('.phrase-card')?.textContent).toContain('karar vermek');

    await page.rerender(paragraph({ status: 'done', text: SIMPLE }));
    expect(page.container.querySelector('.phrase-card')?.textContent).toContain('karar vermek');
    expect(page.container.textContent).toContain(ORIGINAL);
    expect(page.container.textContent).toContain('Simplified text ready');

    await click(page.container.querySelector('.phrase-close'));
    expect(page.container.querySelector('.phrase-card')).toBeNull();
    expect(page.container.textContent).toContain(SIMPLE);
    await page.unmount();
  });

  it('shows the simplified text at once when no card is open', async () => {
    const page = await render(paragraph({ status: 'working' }));
    await page.rerender(paragraph({ status: 'done', text: SIMPLE }));
    expect(page.container.textContent).toContain(SIMPLE);
    await page.unmount();
  });

  it('lets the reader see the simplified text without closing the card first', async () => {
    const page = await render(paragraph({ status: 'waiting' }));
    await click(page.container.querySelector('.phrase-part'));
    await page.rerender(paragraph({ status: 'done', text: SIMPLE }));
    await click([...page.container.querySelectorAll('button')].find((b) => b.textContent === 'Show it'));
    expect(page.container.textContent).toContain(SIMPLE);
    await page.unmount();
  });
});

describe('the word notebook', () => {
  it('gets a phrase when its meaning is opened, once while it stays open', async () => {
    const opened = vi.fn();
    const page = await render(
      createElement(SimplifiedParagraph, {
        original: ORIGINAL,
        state: { status: 'working' },
        lang: 'nl',
        originalLang: 'nl',
        originalShown: false,
        helpLanguage: 'tr',
        phraseHelp: { ...phraseHelp, opened },
        onToggleOriginal: () => undefined,
        onRetry: () => undefined,
        onStartNow: () => undefined,
      }),
    );
    await click(page.container.querySelector('.phrase-part'));
    await click(page.container.querySelector('.phrase-part'));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened.mock.calls[0]?.[0]).toBe(ORIGINAL);
    expect(opened.mock.calls[0]?.[1]).toMatchObject({ lemma: 'een beslissing nemen', meaning: 'karar vermek' });

    await click(page.container.querySelector('.phrase-close'));
    await click(page.container.querySelector('.phrase-part'));
    expect(opened).toHaveBeenCalledTimes(2);
    await page.unmount();
  });
});
