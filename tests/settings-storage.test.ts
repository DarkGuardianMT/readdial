import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_SETTINGS } from '@/lib/settings/schema';
import { loadApiKey, loadSettings, saveApiKey, saveSettings } from '@/lib/settings/storage';

describe('settings storage', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('loads defaults on first run', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await loadApiKey()).toBe('');
  });

  it('saves settings to storage.local and trims the model id', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, level: 'B2', model: '  vendor/model  ' });
    const loaded = await loadSettings();
    expect(loaded.level).toBe('B2');
    expect(loaded.model).toBe('vendor/model');
  });

  it('keeps the API key in storage.local and never in storage.sync', async () => {
    await saveApiKey('  sk-test  ');
    expect(await loadApiKey()).toBe('sk-test');

    const local = await fakeBrowser.storage.local.get(null);
    const sync = await fakeBrowser.storage.sync.get(null);
    expect(local['apiKey:openrouter']).toBe('sk-test');
    expect(sync).toEqual({});
  });

  it('keeps the API key out of the settings object', async () => {
    await saveApiKey('sk-test');
    await saveSettings(DEFAULT_SETTINGS);
    const local = await fakeBrowser.storage.local.get('settings');
    expect(JSON.stringify(local)).not.toContain('sk-test');
  });

  it('removes the key when saved empty', async () => {
    await saveApiKey('sk-test');
    await saveApiKey('   ');
    const local = await fakeBrowser.storage.local.get(null);
    expect(local).not.toHaveProperty('apiKey:openrouter');
  });
});
