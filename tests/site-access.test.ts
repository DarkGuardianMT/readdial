import { describe, expect, it } from 'vitest';
import { ACTION_CLICKED, isActionClickedMessage } from '@/lib/extract/messages';
import { siteMatchPattern } from '@/lib/extract/site-access';

describe('siteMatchPattern', () => {
  it('asks for the one site the article is on', () => {
    expect(siteMatchPattern('https://www.nos.nl/artikel/2563412-iets')).toBe('https://www.nos.nl/*');
    expect(siteMatchPattern('http://example.nl/a?b=c#d')).toBe('http://example.nl/*');
  });

  it('drops the port, which match patterns do not allow', () => {
    expect(siteMatchPattern('https://localhost:8443/page')).toBe('https://localhost/*');
  });

  it('refuses pages extensions cannot read', () => {
    expect(siteMatchPattern('chrome://extensions/')).toBeNull();
    expect(siteMatchPattern('https://chromewebstore.google.com/detail/x')).toBeNull();
    expect(siteMatchPattern('file:///C:/notes.html')).toBeNull();
    expect(siteMatchPattern('not a url')).toBeNull();
  });
});

describe('isActionClickedMessage', () => {
  it('accepts only the toolbar-click message', () => {
    expect(isActionClickedMessage({ type: ACTION_CLICKED, tabId: 4 })).toBe(true);
    expect(isActionClickedMessage({ type: ACTION_CLICKED })).toBe(false);
    expect(isActionClickedMessage({ type: 'other', tabId: 4 })).toBe(false);
    expect(isActionClickedMessage(null)).toBe(false);
  });
});
