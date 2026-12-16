import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { withSendCounter } from '@/lib/providers/counting-provider';
import type { ChatProvider } from '@/lib/providers/types';
import { withSendGate } from '@/lib/providers/guarded-provider';
import { allowCloudSite, cloudPermission, cloudSource, forgetCloudSite, loadCloudSites } from '@/lib/settings/cloud-sites';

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
  it('names a page by its site, and tells pasted text and unknown pages apart', () => {
    expect(cloudSource({ source: 'page', url: 'https://www.nos.nl/artikel/1' })).toEqual({ kind: 'site', site: 'nos.nl' });
    expect(cloudSource({ source: 'page', url: 'https://nl.wikipedia.org/wiki/Delta' })).toEqual({
      kind: 'site',
      site: 'nl.wikipedia.org',
    });
    expect(cloudSource({ source: 'paste', url: null })).toEqual({ kind: 'paste' });
  });

  it('keeps plain http and other ports apart from the https site', () => {
    expect(cloudSource({ source: 'page', url: 'http://nos.nl/a' })).toEqual({ kind: 'site', site: 'http://nos.nl' });
    expect(cloudSource({ source: 'page', url: 'https://nos.nl:8443/a' })).toEqual({ kind: 'site', site: 'nos.nl:8443' });
  });

  it('never treats a page without a web address as pasted text', () => {
    expect(cloudSource({ source: 'page', url: null })).toEqual({ kind: 'unknown' });
    expect(cloudSource({ source: 'page', url: 'not a url' })).toEqual({ kind: 'unknown' });
    expect(cloudSource({ source: 'page', url: 'file:///C:/notes.html' })).toEqual({ kind: 'unknown' });
    expect(cloudSource({ source: 'page', url: 'data:text/html,hallo' })).toEqual({ kind: 'unknown' });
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

  it('keeps both sites when two windows allow one at the same time', async () => {
    fakeBrowser.reset();
    await Promise.all([allowCloudSite('nos.nl'), allowCloudSite('bbc.com'), allowCloudSite('nu.nl')]);
    expect(await loadCloudSites()).toEqual(['bbc.com', 'nos.nl', 'nu.nl']);
  });

  it('drops the old entry that allowed all pasted text', async () => {
    fakeBrowser.reset();
    await fakeBrowser.storage.local.set({ cloudSites: ['nos.nl', 'pasted text'] });
    expect(await loadCloudSites()).toEqual(['nos.nl']);
  });
});

describe('withSendGate', () => {
  it('sends while sending is allowed and cancels once it is not', async () => {
    let allowed = true;
    const inner = fakeProvider(true);
    const gated = withSendGate(inner, () => allowed);
    await gated.chat([{ role: 'user', content: 'Hallo.' }]);
    allowed = false;
    await expect(gated.chat([{ role: 'user', content: 'Hallo.' }])).rejects.toMatchObject({ name: 'AbortError' });
    expect(inner.chat).toHaveBeenCalledTimes(1);
  });

  it('leaves a local provider alone', () => {
    const local = fakeProvider(false);
    expect(withSendGate(local, () => false)).toBe(local);
  });
});

describe('cloudPermission', () => {
  const paste = { source: 'paste' as const, url: null };
  const page = { source: 'page' as const, url: 'https://www.nos.nl/artikel/1' };

  it('asks before sending text that was pasted to stay on this computer', () => {
    expect(cloudPermission({ ...paste, pastedForCloud: false }, [], false)).toEqual({ ask: { kind: 'paste' } });
    expect(cloudPermission(paste, [], false)).toEqual({ ask: { kind: 'paste' } });
    expect(cloudPermission({ ...paste, pastedForCloud: false }, [], true)).toBe('allowed');
  });

  it('sends pasted text without asking when the paste box said it goes to the cloud', () => {
    expect(cloudPermission({ ...paste, pastedForCloud: true }, null, false)).toBe('allowed');
  });

  it('asks once per site, and not before the allowed sites are known', () => {
    expect(cloudPermission(page, null, false)).toBe('loading');
    expect(cloudPermission(page, [], false)).toEqual({ ask: { kind: 'site', site: 'nos.nl' } });
    expect(cloudPermission(page, ['nos.nl'], false)).toBe('allowed');
    // A yes to pasted text says nothing about a site.
    expect(cloudPermission(page, [], true)).toEqual({ ask: { kind: 'site', site: 'nos.nl' } });
  });

  it('never sends a page without a web address', () => {
    expect(cloudPermission({ source: 'page', url: null }, ['nos.nl'], true)).toBe('never');
  });
});
