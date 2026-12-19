import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { NotebookView } from '@/entrypoints/sidepanel/views/NotebookView';
import { loadNotebook, saveLookup, type Lookup } from '@/lib/notebook/store';
import { click, render } from './render-hook';

const TEXT = 'De prijs hangt af van het weer.';

function lookup(lemma: string, meaning: string, word: string): Lookup {
  const start = TEXT.indexOf(word);
  return {
    text: TEXT,
    spans: [{ start, end: start + word.length }],
    lemma,
    meaning,
    explanation: '',
    pageLanguage: 'nl',
    helpLanguage: 'en',
    url: 'https://nos.nl/artikel/1',
  };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(async () => {
  fakeBrowser.reset();
  await saveLookup(lookup('de prijs', 'the price', 'prijs'));
  await saveLookup(lookup('het weer', 'the weather', 'weer'));
  await saveLookup(lookup('de prijs', 'the price', 'prijs'));
});

afterEach(() => vi.unstubAllGlobals());

describe('the Notebook tab', () => {
  it('lists the entries, newest first, and opens one to its sentence with the phrase marked and the site', async () => {
    const page = await render(createElement(NotebookView));
    await settle();
    const lemmas = () => [...page.container.querySelectorAll('.notebook-lemma')].map((element) => element.textContent);
    expect(lemmas()).toEqual(['de prijs', 'het weer']);
    expect(page.container.textContent).toContain('2 words');

    await click(page.container.querySelector('.notebook-head'));
    expect(page.container.querySelector('.notebook-mark')?.textContent).toBe('prijs');
    expect(page.container.querySelector('.notebook-source')?.textContent).toContain('nos.nl');
    // No link back: only the site is kept, not the article's address.
    expect(page.container.querySelector('.notebook-details a')).toBeNull();
    await page.unmount();
  });

  it('deletes an entry with one click', async () => {
    const page = await render(createElement(NotebookView));
    await settle();
    await click(page.container.querySelector('.notebook-remove'));
    await vi.waitFor(async () => expect(await loadNotebook()).toHaveLength(1));
    await settle();
    expect([...page.container.querySelectorAll('.notebook-lemma')].map((element) => element.textContent)).toEqual([
      'het weer',
    ]);
    await page.unmount();
  });

  it('says how to fill an empty notebook', async () => {
    fakeBrowser.reset();
    const page = await render(createElement(NotebookView));
    await settle();
    expect(page.container.querySelector('.notebook-empty')).not.toBeNull();
    await page.unmount();
  });
});
