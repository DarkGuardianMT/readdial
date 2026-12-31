// Lasting, per-site permission to read pages, asked only when the user
// chooses "Read … articles automatically". Without it, ReadDial reads a tab only
// right after a click on its toolbar button (activeTab).
// The manifest lists http and https sites as optional host permissions, so
// nothing is asked at install time and each site is granted one by one.

import { browser } from 'wxt/browser';
import { CHATGPT_ORIGINS } from '../providers/chatgpt-connect';
import { OLLAMA_PERMISSION } from '../providers/ollama';
import { isRestrictedUrl } from './read-page';

/** "https://www.nos.nl/artikel/1" → "https://www.nos.nl/*"; null for pages we cannot read. */
export function siteMatchPattern(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (isRestrictedUrl(url)) return null;
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

export async function hasSiteAccess(url: string): Promise<boolean> {
  const pattern = siteMatchPattern(url);
  if (!pattern) return false;
  return browser.permissions.contains({ origins: [pattern] });
}

/** Shows Chrome's own permission prompt. Call it straight from a click. */
export async function requestSiteAccess(url: string): Promise<boolean> {
  const pattern = siteMatchPattern(url);
  if (!pattern) return false;
  return browser.permissions.request({ origins: [pattern] });
}

/** Sites granted with "Read … articles automatically", as match patterns ("https://nos.nl/*"). */
export async function listSiteAccess(): Promise<string[]> {
  // Not sites to read: OpenRouter, OpenAI's addresses once ChatGPT was connected, and Ollama's.
  const own = new Set([...(browser.runtime.getManifest().host_permissions ?? []), ...CHATGPT_ORIGINS, OLLAMA_PERMISSION]);
  const { origins = [] } = await browser.permissions.getAll();
  return origins.filter((origin) => !own.has(origin)).sort();
}

export async function removeSitePattern(pattern: string): Promise<boolean> {
  return browser.permissions.remove({ origins: [pattern] });
}

export function watchSiteAccess(callback: () => void): () => void {
  browser.permissions.onAdded.addListener(callback);
  browser.permissions.onRemoved.addListener(callback);
  return () => {
    browser.permissions.onAdded.removeListener(callback);
    browser.permissions.onRemoved.removeListener(callback);
  };
}

export async function removeSiteAccess(url: string): Promise<boolean> {
  const pattern = siteMatchPattern(url);
  if (!pattern) return false;
  return browser.permissions.remove({ origins: [pattern] });
}
