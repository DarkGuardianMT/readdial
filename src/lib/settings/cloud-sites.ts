// Sites the reader allowed to send text to the cloud provider. In cloud mode
// nothing from a site is sent before the reader says yes once for that site.
// Kept in chrome.storage.local like everything else.

import { storage } from 'wxt/utils/storage';
import type { Article } from '../extract/types';

/** Stands for all text the reader pasted into ReadDial. */
export const PASTED_TEXT = 'pasted text';

/** "https://www.nos.nl/artikel/1" → "nos.nl"; pasted text gets its own entry. */
export function cloudSiteKey(article: Pick<Article, 'source' | 'url'>): string {
  if (article.source === 'paste' || !article.url) return PASTED_TEXT;
  try {
    return new URL(article.url).hostname.replace(/^www\./, '') || PASTED_TEXT;
  } catch {
    return PASTED_TEXT;
  }
}

const cloudSitesItem = storage.defineItem<string[]>('local:cloudSites', { fallback: [] });

export function loadCloudSites(): Promise<string[]> {
  return cloudSitesItem.getValue();
}

export async function allowCloudSite(site: string): Promise<void> {
  const sites = await cloudSitesItem.getValue();
  if (!sites.includes(site)) await cloudSitesItem.setValue([...sites, site].sort());
}

export async function forgetCloudSite(site: string): Promise<void> {
  await cloudSitesItem.setValue((await cloudSitesItem.getValue()).filter((entry) => entry !== site));
}

export function watchCloudSites(callback: (sites: string[]) => void): () => void {
  return cloudSitesItem.watch((value) => callback(value));
}
