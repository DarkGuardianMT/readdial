// Where settings live: chrome.storage.local only.
// storage.sync is never used, because Chrome copies sync data to Google's
// servers, and the API key must stay in this browser.

import { storage } from 'wxt/utils/storage';
import type { LocalModelId } from '../local/models';
import { withDefaults, type Settings } from './schema';

const settingsItem = storage.defineItem<Partial<Settings> | null>('local:settings', {
  version: 1,
});

// The key is stored apart from the other settings so that passing settings
// around (for example to a prompt or a log line) can never leak it.
const apiKeyItem = storage.defineItem<string>('local:apiKey:openrouter', {
  fallback: '',
});

// Which local models were downloaded. The files themselves are in the
// browser's cache; looking them up there needs the whole WebLLM library.
const localModelsItem = storage.defineItem<LocalModelId[]>('local:downloadedModels', {
  fallback: [],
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

export async function loadLocalModels(): Promise<LocalModelId[]> {
  return localModelsItem.getValue();
}

export async function markLocalModel(model: LocalModelId, downloaded: boolean): Promise<void> {
  const others = (await localModelsItem.getValue()).filter((id) => id !== model);
  await localModelsItem.setValue(downloaded ? [...others, model] : others);
}

export function watchLocalModels(callback: (models: LocalModelId[]) => void): () => void {
  return localModelsItem.watch((value) => callback(value));
}

// Local models for which the reader closed the "reading is slow" notice.
const slowNoticeItem = storage.defineItem<LocalModelId[]>('local:slowNoticeClosed', {
  fallback: [],
});

export async function loadSlowNoticeClosed(): Promise<LocalModelId[]> {
  return slowNoticeItem.getValue();
}

export async function closeSlowNotice(model: LocalModelId): Promise<void> {
  const closed = await slowNoticeItem.getValue();
  if (!closed.includes(model)) await slowNoticeItem.setValue([...closed, model]);
}
