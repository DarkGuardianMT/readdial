// Sites the reader allowed to send text to the cloud provider. In cloud mode
// nothing from a site is sent before the reader says yes once for that site.
// Text the reader pastes needs no yes when the note next to the paste box said
// it goes to the cloud: they hand it over themselves. Text pasted while the note
// said it stays on this computer is asked about. A page whose address cannot be
// told is never sent. Kept in chrome.storage.local like everything else.

import { storage } from 'wxt/utils/storage';
import type { Article } from '../extract/types';
import { atomically } from './atomic';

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
  article: Pick<Article, 'source' | 'url' | 'pastedForCloud'>,
  /** The sites the reader allowed; null while they load. */
  allowedSites: string[] | null,
  /** The reader said yes to sending this very text. */
  pasteAllowed: boolean,
): CloudPermission {
  const source = cloudSource(article);
  switch (source.kind) {
    case 'paste':
      return article.pastedForCloud || pasteAllowed ? 'allowed' : { ask: source };
    case 'site':
      if (allowedSites === null) return 'loading';
      return allowedSites.includes(source.site) ? 'allowed' : { ask: source };
    case 'unknown':
      return 'never';
  }
}

const cloudSitesItem = storage.defineItem<string[]>('local:cloudOrigins', { fallback: [] });

/**
 * The list before 2026-12-16 left out "www.", so it does not say which address
 * the reader said yes to. Those sites are asked about again.
 */
const OLD_LIST = 'local:cloudSites';

export async function loadCloudSites(): Promise<string[]> {
  await storage.removeItem(OLD_LIST);
  return cloudSitesItem.getValue();
}

// Atomic: two windows allowing two sites at once must end with both.
export function allowCloudSite(site: string): Promise<void> {
  return atomically('cloudSites', async () => {
    const sites = await cloudSitesItem.getValue();
    if (!sites.includes(site)) await cloudSitesItem.setValue([...sites, site].sort());
  });
}

export function forgetCloudSite(site: string): Promise<void> {
  return atomically('cloudSites', async () => {
    await cloudSitesItem.setValue((await cloudSitesItem.getValue()).filter((entry) => entry !== site));
  });
}

/**
 * Runs `send` if the site is allowed in storage right now, else resolves to
 * null. The list is read, and the request started, while no window can change
 * it: once a Forget is done, no window starts another request for that site,
 * also not one that has not heard of it yet. `send` must start its request at
 * once; it is not waited for here.
 */
export async function sendIfSiteAllowed<T>(site: string, send: () => Promise<T>): Promise<{ answer: Promise<T> } | null> {
  return atomically('cloudSites', async () => {
    if (!(await cloudSitesItem.getValue()).includes(site)) return null;
    const answer = send();
    // The caller handles a failure, but only after the lock is given back.
    answer.catch(() => {});
    return { answer };
  });
}

export function watchCloudSites(callback: (sites: string[]) => void): () => void {
  return cloudSitesItem.watch((value) => callback(value ?? []));
}
