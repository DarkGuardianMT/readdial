// Where settings live: chrome.storage.local only.
// storage.sync is never used, because Chrome copies sync data to Google's
// servers, and the API key must stay in this browser.

import { storage } from 'wxt/utils/storage';
import { withDefaults, type Settings } from './schema';

const settingsItem = storage.defineItem<Partial<Settings> | null>('local:settings', {
  version: 1,
});

// The key is stored apart from the other settings so that passing settings
// around (for example to a prompt or a log line) can never leak it.
const apiKeyItem = storage.defineItem<string>('local:apiKey:openrouter', {
  fallback: '',
});

export async function loadSettings(): Promise<Settings> {
  return withDefaults(await settingsItem.getValue());
}

export async function saveSettings(settings: Settings): Promise<void> {
  await settingsItem.setValue({ ...settings, model: settings.model.trim() });
}

export function watchSettings(callback: (settings: Settings) => void): () => void {
  return settingsItem.watch((value) => callback(withDefaults(value)));
}

export async function loadApiKey(): Promise<string> {
  return apiKeyItem.getValue();
}

export async function saveApiKey(apiKey: string): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed === '') {
    await apiKeyItem.removeValue();
  } else {
    await apiKeyItem.setValue(trimmed);
  }
}

export function watchApiKey(callback: (apiKey: string) => void): () => void {
  return apiKeyItem.watch((value) => callback(value));
}
