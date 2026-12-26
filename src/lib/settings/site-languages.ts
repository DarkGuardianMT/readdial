// The language of the sites the reader allowed (the cloud consent, or "Always
// allow" for reading), so the small window need not look at a page of that
// site again: a site is nearly always in one language (user decision,
// 2026-12-19). Only sites on one of those two lists are kept, so this names no
// site the extension or the browser did not keep already; Forget and Remove
// drop the site's language too. Kept in chrome.storage.local.

import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { siteMatchPattern } from '../extract/site-access';
import { atomically } from './atomic';
import { loadAllCloudSites } from './cloud-sites';
import { isPageLanguage, type PageLanguage } from './schema';

/** Site ("https://www.nos.nl") → its language, oldest first. */
const siteLanguagesItem = storage.defineItem<Record<string, PageLanguage>>('local:siteLanguages', { fallback: {} });

/** More sites than anyone allows; the oldest go first. */
const MAX_SITES = 500;

/** Allowed to send text to the cloud, or to be read without a click. */
async function isAllowed(site: string, cloudSites: readonly string[]): Promise<boolean> {
  if (cloudSites.includes(site)) return true;
  const pattern = siteMatchPattern(`${site}/`);
  if (!pattern) return false;
  try {
    return await browser.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

/** The language remembered for a site that is still allowed, or null. */
export async function siteLanguage(site: string): Promise<PageLanguage | null> {
  const known = (await siteLanguagesItem.getValue())[site];
  if (!isPageLanguage(known)) return null;
  return (await isAllowed(site, await loadAllCloudSites())) ? known : null;
}

/** Remembers the language a page of an allowed site was clearly in; other sites are not kept. */
export async function rememberSiteLanguage(site: string, language: PageLanguage): Promise<void> {
  if (!(await isAllowed(site, await loadAllCloudSites()))) return;
  await atomically('siteLanguages', async () => {
    const all = await siteLanguagesItem.getValue();
    if (all[site] === language) return;
    const others = Object.entries(all).filter(([known]) => known !== site);
    await siteLanguagesItem.setValue(Object.fromEntries([...others.slice(-(MAX_SITES - 1)), [site, language]]));
  });
}

/** Drops the languages of sites that are no longer allowed: after Forget or Remove. */
export async function pruneSiteLanguages(): Promise<void> {
  const cloudSites = await loadAllCloudSites();
  await atomically('siteLanguages', async () => {
    const all = Object.entries(await siteLanguagesItem.getValue());
    const kept: [string, PageLanguage][] = [];
    for (const entry of all) if (await isAllowed(entry[0], cloudSites)) kept.push(entry);
    if (kept.length !== all.length) await siteLanguagesItem.setValue(Object.fromEntries(kept));
  });
}
