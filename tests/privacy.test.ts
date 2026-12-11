import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { withSendCounter } from '@/lib/providers/counting-provider';
import type { ChatProvider } from '@/lib/providers/types';
import { PASTED_TEXT, allowCloudSite, cloudSiteKey, forgetCloudSite, loadCloudSites } from '@/lib/settings/cloud-sites';

function fakeProvider(sendsTextOffDevice: boolean): ChatProvider {
  return {
    id: 'fake',
    label: 'Fake',
    sendsTextOffDevice,
    chat: vi.fn(async () => ({ text: 'ok', model: 'fake' })),
  };
}

describe('withSendCounter', () => {
  it('counts the user text of every request that leaves the device', async () => {
    const onSend = vi.fn();
    const provider = withSendCounter(fakeProvider(true), onSend);
    await provider.chat([
      { role: 'system', content: 'a long prompt that is ours, not the reader’s' },
      { role: 'user', content: 'Hallo wereld.' },
    ]);
    expect(onSend).toHaveBeenCalledWith({ requests: 1, characters: 13 });
  });

  it('leaves a local provider alone', () => {
    const local = fakeProvider(false);
    expect(withSendCounter(local, vi.fn())).toBe(local);
  });
});

describe('cloud sites', () => {
  it('names a page by its host and all pasted text alike', () => {
    expect(cloudSiteKey({ source: 'page', url: 'https://www.nos.nl/artikel/1' })).toBe('nos.nl');
    expect(cloudSiteKey({ source: 'page', url: 'https://nl.wikipedia.org/wiki/Delta' })).toBe('nl.wikipedia.org');
    expect(cloudSiteKey({ source: 'paste', url: null })).toBe(PASTED_TEXT);
    expect(cloudSiteKey({ source: 'page', url: 'not a url' })).toBe(PASTED_TEXT);
  });

  it('remembers allowed sites once each and forgets them', async () => {
    fakeBrowser.reset();
    await allowCloudSite('nos.nl');
    await allowCloudSite('nos.nl');
    await allowCloudSite('bbc.com');
    expect(await loadCloudSites()).toEqual(['bbc.com', 'nos.nl']);
    await forgetCloudSite('nos.nl');
    expect(await loadCloudSites()).toEqual(['bbc.com']);
  });
});
