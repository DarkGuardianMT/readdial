import { describe, expect, it } from 'vitest';
import { GOOGLE_TRANSLATE_MAX_CHARS, googleTranslateTitle, googleTranslateUrl } from '@/lib/translate/google-link';

describe('googleTranslateUrl', () => {
  it('fills in the text and both languages', () => {
    const url = new URL(googleTranslateUrl('Hij neemt  de  telefoon niet op.', 'nl', 'tr'));
    expect(url.origin).toBe('https://translate.google.com');
    expect(url.searchParams.get('sl')).toBe('nl');
    expect(url.searchParams.get('tl')).toBe('tr');
    expect(url.searchParams.get('text')).toBe('Hij neemt de telefoon niet op.');
  });

  it('uses the main language part, and lets Google guess an unknown one', () => {
    expect(new URL(googleTranslateUrl('x', 'nl-NL', 'en')).searchParams.get('sl')).toBe('nl');
    expect(new URL(googleTranslateUrl('x', '', 'en')).searchParams.get('sl')).toBe('auto');
    expect(new URL(googleTranslateUrl('x', undefined, 'en')).searchParams.get('sl')).toBe('auto');
  });

  it('keeps long text under the limit without cutting a word', () => {
    const text = 'woord '.repeat(2000);
    const sent = new URL(googleTranslateUrl(text, 'nl', 'tr')).searchParams.get('text') ?? '';
    expect(sent.length).toBeLessThanOrEqual(GOOGLE_TRANSLATE_MAX_CHARS);
    expect(sent.endsWith('woord')).toBe(true);
  });

  it('carries characters that need escaping', () => {
    const text = 'A & B? 50% #1 "café"';
    expect(new URL(googleTranslateUrl(text, 'nl', 'tr')).searchParams.get('text')).toBe(text);
  });
});

describe('googleTranslateTitle', () => {
  it('says that the text goes to Google and can stay in the history', () => {
    const title = googleTranslateTitle('Hij neemt de telefoon niet op.');
    expect(title).toContain('goes to Google');
    expect(title).toContain('history');
    expect(title).not.toContain('left out');
  });

  it('says when the text is too long to fit', () => {
    expect(googleTranslateTitle('woord '.repeat(2000))).toContain('the rest is left out');
  });
});
