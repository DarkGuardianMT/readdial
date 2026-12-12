// Where settings live: chrome.storage.local only.
// storage.sync is never used, because Chrome copies sync data to Google's
// servers, and the API key must stay in this browser.

import { storage } from 'wxt/utils/storage';
import type { LocalModelId } from '../local/models';
import { atomically } from './atomic';
import { withDefaults, type Limits, type Settings } from './schema';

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

/** Some settings, to change; limits can be changed one by one. */
export type SettingsPatch = Partial<Omit<Settings, 'limits'>> & { limits?: Partial<Limits> };

/**
 * Changes only the given settings, on top of what is stored now: a change made
 * in another window in the meantime is kept. Pass a function to work out the
 * change from the stored settings.
 */
export function updateSettings(patch: SettingsPatch | ((current: Settings) => SettingsPatch)): Promise<Settings> {
  return atomically('settings', async () => {
    const current = withDefaults(await settingsItem.getValue());
    const change = typeof patch === 'function' ? patch(current) : patch;
    const next: Settings = { ...current, ...change, limits: { ...current.limits, ...change.limits } };
    next.model = next.model.trim();
    await settingsItem.setValue(next);
    return next;
  });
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
  await atomically('downloadedModels', async () => {
    const others = (await localModelsItem.getValue()).filter((id) => id !== model);
    await localModelsItem.setValue(downloaded ? [...others, model] : others);
  });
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
  await atomically('slowNoticeClosed', async () => {
    const closed = await slowNoticeItem.getValue();
    if (!closed.includes(model)) await slowNoticeItem.setValue([...closed, model]);
  });
}
