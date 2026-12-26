// Sites the reader allowed to send text to a cloud provider. In cloud mode
// nothing from a site is sent before the reader says yes once for that site.
// Each cloud has its own list: a yes to OpenRouter is none to OpenAI.
// Text the reader pastes needs no yes when the note next to the paste box said
// it goes to the cloud: they hand it over themselves. Text pasted while the note
// said it stays on this computer is asked about. A page whose address cannot be
// told is never sent. Kept in chrome.storage.local like everything else.

import { storage } from 'wxt/utils/storage';
import type { Article } from '../extract/types';
import { atomically } from './atomic';
import type { ProviderId } from './schema';

/** Where an article's text comes from, as far as sending it to the cloud goes. */
export type CloudSource =
  /** Pasted by the reader: sent without asking only when the paste box said so. */
  | { kind: 'paste' }
  /** A web page: sent once the reader allowed this site, named by its origin ("https://www.nos.nl"). */
  | { kind: 'site'; site: string }
  /** A page whose address is missing or not a web address: never sent. */
  | { kind: 'unknown' };

/**
 * "https://www.nos.nl/artikel/1" → site "https://www.nos.nl". A yes is for that
 * exact address: "https://nos.nl", plain http and another port are other sites,
 * as they are for the browser.
 */
export function cloudSource(article: Pick<Article, 'source' | 'url'>): CloudSource {
  if (article.source === 'paste') return { kind: 'paste' };
  if (!article.url) return { kind: 'unknown' };
  let url: URL;
  try {
    url = new URL(article.url);
  } catch {
    return { kind: 'unknown' };
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname === '') return { kind: 'unknown' };
  return { kind: 'site', site: url.origin };
}

/** How a site is shown: "www.nos.nl", and with "http://" kept, so it stands out. */
export function cloudSiteLabel(site: string): string {
  return site.replace(/^https:\/\//, '');
}

export type CloudPermission =
  | 'allowed'
  /** Nothing is sent until the reader says yes to this. */
  | { ask: { kind: 'paste' } | { kind: 'site'; site: string } }
  /** Nothing is sent. "loading": the allowed sites are not known yet. */
  | 'loading'
  | 'never';

/** Whether an article's text may go to the cloud now. */
export function cloudPermission(
  article: Pick<Article, 'source' | 'url' | 'pastedFor'>,
  /** The cloud in use. */
  provider: ProviderId,
  /** The sites the reader allowed for it; null while they load. */
  allowedSites: string[] | null,
  /** The reader said yes to sending it this very text. */
  pasteAllowed: boolean,
): CloudPermission {
  const source = cloudSource(article);
  switch (source.kind) {
    case 'paste':
      return article.pastedFor === provider || pasteAllowed ? 'allowed' : { ask: source };
    case 'site':
      if (allowedSites === null) return 'loading';
      return allowedSites.includes(source.site) ? 'allowed' : { ask: source };
    case 'unknown':
      return 'never';
  }
}

/** Every cloud's list. A provider without one has no sites, so nothing with a site goes there. */
const siteLists = {
  openrouter: storage.defineItem<string[]>('local:cloudOrigins', { fallback: [] }),
  chatgpt: storage.defineItem<string[]>('local:chatgptOrigins', { fallback: [] }),
};
type SiteList = (typeof siteLists)[keyof typeof siteLists];

const listOf = (provider: string): SiteList | undefined =>
  Object.hasOwn(siteLists, provider) ? siteLists[provider as keyof typeof siteLists] : undefined;

/** The providers that ask for each site. */
export const CLOUDS_WITH_SITES = Object.keys(siteLists) as (keyof typeof siteLists)[];

/**
 * The list before 2026-12-16 left out "www.", so it does not say which address
 * the reader said yes to. Those sites are asked about again.
 */
const OLD_LIST = 'local:cloudSites';

export async function loadCloudSites(provider: ProviderId): Promise<string[]> {
  await storage.removeItem(OLD_LIST);
  return (await listOf(provider)?.getValue()) ?? [];
}

/** The sites allowed for any cloud. */
export async function loadAllCloudSites(): Promise<string[]> {
  return [...new Set((await Promise.all(CLOUDS_WITH_SITES.map(loadCloudSites))).flat())];
}

// Atomic: two windows allowing two sites at once must end with both.
export function allowCloudSite(provider: ProviderId, site: string): Promise<void> {
  return atomically('cloudSites', async () => {
    const list = listOf(provider);
    const sites = (await list?.getValue()) ?? [];
    if (!sites.includes(site)) await list?.setValue([...sites, site].sort());
  });
}

export function forgetCloudSite(provider: ProviderId, site: string): Promise<void> {
  return atomically('cloudSites', async () => {
    const list = listOf(provider);
    await list?.setValue((await list.getValue()).filter((entry) => entry !== site));
  });
}

/**
 * Runs `send` if the site is allowed for this provider in storage right now, else resolves to
 * null. The list is read, and the request started, while no window can change
 * it: once a Forget is done, no window starts another request for that site,
 * also not one that has not heard of it yet. `send` must start its request at
 * once; it is not waited for here.
 */
export async function sendIfSiteAllowed<T>(
  provider: string,
  site: string,
  send: () => Promise<T>,
): Promise<{ answer: Promise<T> } | null> {
  return atomically('cloudSites', async () => {
    if (!(await listOf(provider)?.getValue())?.includes(site)) return null;
    const answer = send();
    // The caller handles a failure, but only after the lock is given back.
    answer.catch(() => {});
    return { answer };
  });
}

export function watchCloudSites(provider: ProviderId, callback: (sites: string[]) => void): () => void {
  return listOf(provider)?.watch((value) => callback(value ?? [])) ?? (() => {});
}
