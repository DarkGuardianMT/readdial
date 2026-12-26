import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { allowCloudSite, forgetCloudSite } from '@/lib/settings/cloud-sites';
import { pruneSiteLanguages, rememberSiteLanguage, siteLanguage } from '@/lib/settings/site-languages';

describe('the language of allowed sites', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    // No site has "Always allow" here.
    vi.spyOn(fakeBrowser.permissions, 'contains').mockResolvedValue(false as never);
  });

  it('is remembered for an allowed site only', async () => {
    await allowCloudSite('openrouter', 'https://www.bbc.co.uk');
    await rememberSiteLanguage('https://www.bbc.co.uk', 'en');
    await rememberSiteLanguage('https://www.nos.nl', 'nl');
    expect(await siteLanguage('https://www.bbc.co.uk')).toBe('en');
    expect(await siteLanguage('https://www.nos.nl')).toBeNull();
    const stored = await fakeBrowser.storage.local.get('siteLanguages');
    expect(stored).toEqual({ siteLanguages: { 'https://www.bbc.co.uk': 'en' } });
  });

  it('is remembered for a site that may be read without a click', async () => {
    vi.spyOn(fakeBrowser.permissions, 'contains').mockImplementation((async ({ origins }: { origins?: string[] }) => origins?.[0] === 'https://www.theguardian.com/*') as never);
    await rememberSiteLanguage('https://www.theguardian.com', 'en');
    expect(await siteLanguage('https://www.theguardian.com')).toBe('en');
  });

  it('goes with the site when it is forgotten', async () => {
    await allowCloudSite('openrouter', 'https://www.bbc.co.uk');
    await rememberSiteLanguage('https://www.bbc.co.uk', 'en');
    await forgetCloudSite('openrouter', 'https://www.bbc.co.uk');
    expect(await siteLanguage('https://www.bbc.co.uk')).toBeNull();
    await pruneSiteLanguages();
    expect(await fakeBrowser.storage.local.get('siteLanguages')).toEqual({ siteLanguages: {} });
  });
});
