import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { afterLoad, isListPage, rememberArticle, samePage } from '@/lib/extract/auto-read';
import type { Article } from '@/lib/extract/types';

const body = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document.body as unknown as Element;

describe('isListPage', () => {
  it('tells a home page from an article', () => {
    const links = '<li><a href="/1">Brand in een loods in Apeldoorn, niemand gewond</a> 12:30</li>'.repeat(5);
    expect(isListPage(body(`<ul>${links}</ul>`))).toBe(true);
    const article = '<p>De gemeente sluit de weg af, zei <a href="/w">de wethouder</a> op een bijeenkomst voor bewoners.</p>'.repeat(5);
    expect(isListPage(body(article))).toBe(false);
    expect(isListPage(body(''))).toBe(false);
  });
});

describe('afterLoad', () => {
  const article = { source: 'page' as const, tabId: 7, url: 'https://www.nu.nl/a/1.html' };

  it('reads the next article in the same tab', () => {
    expect(afterLoad(article, { id: 7, url: 'https://www.nu.nl/a/2.html' })).toBe('read');
    expect(afterLoad(null, { id: 7, url: 'https://www.nu.nl/a/2.html' })).toBe('read');
  });

  it('only brings the cards back when the same page was loaded again', () => {
    expect(afterLoad(article, { id: 7, url: 'https://www.nu.nl/a/1.html#reacties' })).toBe('restart-cards');
  });

  it('says so when Chrome gives no access to the new page', () => {
    expect(afterLoad(article, { id: 7 })).toBe('no-access');
    expect(afterLoad(null, { id: 7 })).toBe('no-access');
  });

  it('leaves other tabs and pasted text alone', () => {
    expect(afterLoad(article, { id: 8 })).toBe('nothing');
    expect(afterLoad({ source: 'paste', url: null }, { id: 7 })).toBe('nothing');
    expect(afterLoad(article, { id: 8, url: 'https://www.nu.nl/a/2.html' })).toBe('nothing');
    expect(afterLoad({ source: 'paste', url: null }, { id: 7, url: 'https://www.nu.nl/a/2.html' })).toBe('nothing');
  });

  it('compares addresses without the fragment', () => {
    expect(samePage('https://a.nl/x#1', 'https://a.nl/x')).toBe(true);
    expect(samePage('https://a.nl/x?p=1', 'https://a.nl/x')).toBe(false);
  });
});

describe('rememberArticle', () => {
  const make = (url: string, text: string, tabId = 7): Article => ({
    source: 'page', title: 'T', url, siteName: null, lang: 'nl', tabId, blocks: [{ kind: 'paragraph', text }],
  });

  it('gives back the article read before, so it is not simplified again', () => {
    const recent: Article[] = [];
    const first = rememberArticle(recent, make('https://a.nl/1', 'Een.'));
    rememberArticle(recent, make('https://a.nl/2', 'Twee.'));
    expect(rememberArticle(recent, make('https://a.nl/1', 'Een.'))).toBe(first);
    expect(recent).toHaveLength(2);
  });

  it('takes the new one when the text or the tab differs', () => {
    const recent: Article[] = [];
    const first = rememberArticle(recent, make('https://a.nl/1', 'Een.'));
    expect(rememberArticle(recent, make('https://a.nl/1', 'Een, bijgewerkt.'))).not.toBe(first);
    expect(rememberArticle(recent, make('https://a.nl/1', 'Een.', 8))).not.toBe(first);
  });

  it('forgets the oldest', () => {
    const recent: Article[] = [];
    for (let i = 0; i < 15; i++) rememberArticle(recent, make(`https://a.nl/${i}`, 'Een.'));
    expect(recent).toHaveLength(10);
    expect(recent[0]?.url).toBe('https://a.nl/14');
  });
});
