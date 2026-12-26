import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_SETTINGS, helpLanguageFor } from '@/lib/settings/schema';
import { rebaseDraft, settingsPatch, validPatch } from '@/lib/settings/draft';
import { closeSlowNotice, loadApiKey, loadLocalModels, loadSettings, loadSlowNoticeClosed, markLocalModel, saveApiKey, updateSettings } from '@/lib/settings/storage';

describe('settings storage', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('loads defaults on first run', async () => {
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, helpLanguage: helpLanguageFor(navigator.language) });
    expect(await loadApiKey()).toBe('');
  });

  it('saves settings to storage.local and trims the model id', async () => {
    await updateSettings({ levels: { nl: 'B2', en: 'A2' }, model: '  vendor/model  ' });
    const loaded = await loadSettings();
    expect(loaded.levels).toEqual({ nl: 'B2', en: 'A2' });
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
    await updateSettings({ levels: { nl: 'A2', en: 'B1' } });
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

describe('changes made at nearly the same time', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('keeps both settings changes, also of single limits', async () => {
    await Promise.all([
      updateSettings((current) => ({ levels: { ...current.levels, en: 'A2' } })),
      updateSettings({ helpLanguage: 'en' }),
      updateSettings({ limits: { maxParagraphsPerPage: 10 } }),
      updateSettings((current) => ({ limits: { monthlyBudgetUsd: current.limits.monthlyBudgetUsd + 1 } })),
    ]);
    const loaded = await loadSettings();
    expect(loaded).toMatchObject({ levels: { nl: 'B1', en: 'A2' }, helpLanguage: 'en' });
    expect(loaded.limits).toMatchObject({
      maxParagraphsPerPage: 10,
      monthlyBudgetUsd: DEFAULT_SETTINGS.limits.monthlyBudgetUsd + 1,
      maxCharsPerRequest: DEFAULT_SETTINGS.limits.maxCharsPerRequest,
    });
  });

  it('keeps both downloaded-model marks and both closed notices', async () => {
    await Promise.all([markLocalModel('Qwen3.5-4B-q4f16_1-MLC', true), markLocalModel('Qwen3.5-2B-q4f16_1-MLC', true)]);
    expect((await loadLocalModels()).sort()).toEqual(['Qwen3.5-2B-q4f16_1-MLC', 'Qwen3.5-4B-q4f16_1-MLC']);
    await Promise.all([closeSlowNotice('Qwen3.5-4B-q4f16_1-MLC'), closeSlowNotice('Qwen3.5-2B-q4f16_1-MLC')]);
    expect(await loadSlowNoticeClosed()).toHaveLength(2);
  });
});

describe('the Settings draft', () => {
  const stored = { ...DEFAULT_SETTINGS, levels: { nl: 'B1' as const, en: 'B1' as const } };

  it('saves only what the reader changed', () => {
    const draft = { ...stored, readingLanguages: ['en' as const], limits: { ...stored.limits, maxParagraphsPerPage: 5 } };
    expect(settingsPatch(stored, draft)).toEqual({ readingLanguages: ['en'], limits: { maxParagraphsPerPage: 5 } });
    expect(settingsPatch(stored, stored)).toEqual({});
  });

  it('takes changes from another window and keeps the reader\'s own', () => {
    const draft = { ...stored, readingLanguages: ['en' as const] };
    const elsewhere = { ...stored, levels: { nl: 'A2' as const, en: 'B1' as const }, helpLanguage: 'en' as const, limits: { ...stored.limits, monthlyBudgetUsd: 9 } };
    expect(rebaseDraft(draft, stored, elsewhere)).toEqual({ ...elsewhere, readingLanguages: ['en'] });
  });

  it('saves the valid changes and leaves out a value with an error', () => {
    const draft = {
      ...stored,
      helpLanguage: 'en' as const,
      model: 'has space',
      limits: { ...stored.limits, maxParagraphsPerPage: 0, monthlyBudgetUsd: 3 },
    };
    const errors = { model: 'Model id cannot contain spaces.', maxParagraphsPerPage: 'Must be between 1 and 200.' };
    expect(validPatch(stored, draft, errors)).toEqual({ helpLanguage: 'en', limits: { monthlyBudgetUsd: 3 } });
    expect(validPatch(stored, { ...stored, model: 'x y' }, { model: 'bad' })).toEqual({});
  });
});
