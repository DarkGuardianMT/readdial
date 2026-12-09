// Lasting, per-site permission to read pages, asked only when the user
// chooses "Always allow on this site". Without it, ReadDial reads a tab only
// right after a click on its toolbar button (activeTab).
// The manifest lists http and https sites as optional host permissions, so
// nothing is asked at install time and each site is granted one by one.

import { browser } from 'wxt/browser';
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

export async function removeSiteAccess(url: string): Promise<boolean> {
  const pattern = siteMatchPattern(url);
  if (!pattern) return false;
  return browser.permissions.remove({ origins: [pattern] });
}
