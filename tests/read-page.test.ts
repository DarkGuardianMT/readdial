import { describe, expect, it } from 'vitest';
import { classifyScriptError, isRestrictedUrl } from '@/lib/extract/read-page';

describe('isRestrictedUrl', () => {
  it('flags pages Chrome never lets extensions script', () => {
    expect(isRestrictedUrl('chrome://extensions/')).toBe(true);
    expect(isRestrictedUrl('https://chromewebstore.google.com/detail/abc')).toBe(true);
    expect(isRestrictedUrl('about:blank')).toBe(true);
  });

  it('allows normal websites', () => {
    expect(isRestrictedUrl('https://nos.nl/artikel/123')).toBe(false);
    expect(isRestrictedUrl('https://nl.wikipedia.org/wiki/Amsterdam')).toBe(false);
  });
});

describe('classifyScriptError', () => {
  it('recognises restricted pages', () => {
    expect(classifyScriptError('Cannot access a chrome:// URL')).toBe('restricted');
    expect(classifyScriptError('The extensions gallery cannot be scripted.')).toBe('restricted');
  });

  it('recognises missing access to the tab', () => {
    expect(
      classifyScriptError(
        'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
      ),
    ).toBe('no-access');
  });

  it('falls back to a generic failure', () => {
    expect(classifyScriptError('Frame with ID 0 was removed.')).toBe('failed');
  });
});

describe('readActivePage', () => {
  it('takes the address from the page that was read, not from the tab', async () => {
    const { fakeBrowser } = await import('wxt/testing/fake-browser');
    const { vi } = await import('vitest');
    const { readActivePage } = await import('@/lib/extract/read-page');
    // Tests run without a DOM: a stand-in parser that finds one paragraph.
    const paragraph = {
      tagName: 'P',
      textContent: 'Dit is een lange alinea van een andere website, met genoeg woorden om te tellen.',
      querySelector: () => null,
      closest: () => null,
    };
    vi.stubGlobal(
      'DOMParser',
      class {
        parseFromString() {
          return { querySelectorAll: () => [], body: { querySelectorAll: () => [paragraph] } };
        }
      },
    );
    // The tab still says nos.nl, but it moved on to bbc.com before the script ran.
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([{ id: 7, url: 'https://nos.nl/artikel/1', title: 'NOS' }] as never);
    (fakeBrowser as unknown as { scripting: unknown }).scripting = {
      executeScript: vi.fn(async () => [
        {
          result: {
            ok: true,
            title: 'BBC',
            html: '<p>…</p>',
            lang: 'nl',
            siteName: null,
            url: 'https://www.bbc.com/news/1',
          },
        },
      ]),
    };
    const result = await readActivePage();
    expect(result.ok && result.article.url).toBe('https://www.bbc.com/news/1');
    vi.unstubAllGlobals();
  });

  it('gives the page without text when no article was found, so text can be picked on it', async () => {
    const { fakeBrowser } = await import('wxt/testing/fake-browser');
    const { vi } = await import('vitest');
    const { readActivePage } = await import('@/lib/extract/read-page');
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([{ id: 7, url: 'https://a.nl/x', title: 'A' }] as never);
    (fakeBrowser as unknown as { scripting: unknown }).scripting = {
      executeScript: vi.fn(async () => [
        { result: { ok: false, reason: 'no-article', title: 'A', lang: 'nl', url: 'https://a.nl/x' } },
      ]),
    };
    expect(await readActivePage()).toMatchObject({
      ok: false,
      error: 'no-article',
      page: { source: 'page', url: 'https://a.nl/x', tabId: 7, blocks: [] },
    });
  });
});
