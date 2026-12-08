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
