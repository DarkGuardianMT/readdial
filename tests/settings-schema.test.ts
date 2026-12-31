import { describe, expect, it, vi } from 'vitest';
import { downloadMinutes, LOCAL_MODELS } from '@/lib/local/models';
import { phrasePromptVersionFor } from '@/lib/phrases/prompts';
import {
  readingSettings,
  activeModelKey,
  DEFAULT_SETTINGS,
  hasErrors,
  helpLanguageFor,
  isCloud,
  isSetupComplete,
  PROVIDERS,
  runsOnDevice,
  usesBuiltInModel,
  validateSettings,
  withDefaults,
  type Settings,
} from '@/lib/settings/schema';
import { promptVersionFor } from '@/lib/simplify/prompts';

function settingsWith(patch: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...patch };
}

describe('validateSettings', () => {
  it('accepts the defaults', () => {
    expect(validateSettings(DEFAULT_SETTINGS)).toEqual({});
  });

  it('rejects a model id with spaces', () => {
    const errors = validateSettings(settingsWith({ model: 'vendor/ model' }));
    expect(errors.model).toBeDefined();
  });

  it('rejects limits outside their range', () => {
    const errors = validateSettings(
      settingsWith({
        limits: { monthlyBudgetUsd: -1, maxCharsPerRequest: 50, maxParagraphsPerPage: 1000 },
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'maxCharsPerRequest',
      'maxParagraphsPerPage',
      'monthlyBudgetUsd',
    ]);
  });

  it('rejects an empty number field (NaN)', () => {
    const errors = validateSettings(
      settingsWith({ limits: { ...DEFAULT_SETTINGS.limits, monthlyBudgetUsd: Number.NaN } }),
    );
    expect(errors.monthlyBudgetUsd).toBe('Enter a number.');
  });

  it('allows a fractional budget but not fractional counts', () => {
    const errors = validateSettings(
      settingsWith({
        limits: { monthlyBudgetUsd: 1.5, maxCharsPerRequest: 1500.5, maxParagraphsPerPage: 10 },
      }),
    );
    expect(errors).toEqual({ maxCharsPerRequest: 'Must be a whole number.' });
    expect(hasErrors(errors)).toBe(true);
  });
});

describe('where a model runs', () => {
  it('tells the cloud from this computer', () => {
    expect(isCloud('openrouter')).toBe(true);
    expect(isCloud('webllm')).toBe(false);
    expect(runsOnDevice(settingsWith({ provider: 'webllm' }))).toBe(true);
    expect(runsOnDevice(settingsWith({ provider: 'openrouter' }))).toBe(false);
    expect(usesBuiltInModel(settingsWith({ provider: 'webllm' }))).toBe(true);
    expect(usesBuiltInModel(settingsWith({ provider: 'openrouter' }))).toBe(false);
  });

  it('takes Ollama for a model on this device, but not for the one in Chrome', () => {
    const ollama = settingsWith({ provider: 'ollama', ollamaModel: 'qwen3.5:4b' });
    expect(isCloud('ollama')).toBe(false);
    expect(runsOnDevice(ollama)).toBe(true);
    expect(usesBuiltInModel(ollama)).toBe(false);
    // The prompts measured with local models, not the cloud's.
    expect(promptVersionFor('ollama')).toBe(promptVersionFor('webllm'));
    expect(phrasePromptVersionFor('ollama')).toBe(phrasePromptVersionFor('webllm'));
    expect(promptVersionFor('ollama')).not.toBe(promptVersionFor('openrouter'));
    expect(activeModelKey(ollama)).toBe('ollama:qwen3.5:4b');
    // Only these leave the computer: another one has to be added here on purpose.
    expect(PROVIDERS.map(({ id }) => id).filter(isCloud)).toEqual(['chatgpt', 'openrouter']);
  });

  it('needs a model picked from Ollama, not a key or a download', () => {
    expect(isSetupComplete(settingsWith({ provider: 'ollama' }), 'sk-or-1', [LOCAL_MODELS[0].id])).toBe(false);
    expect(isSetupComplete(settingsWith({ provider: 'ollama', ollamaModel: 'qwen3.5:4b' }), '', [])).toBe(true);
    expect(withDefaults({ level: 'B1' }).ollamaModel).toBe('');
  });

  it('treats an unknown provider as cloud, so the stricter rules apply', () => {
    expect(isCloud('something-new')).toBe(true);
    expect(isCloud('toString')).toBe(true);
  });
});

describe('isSetupComplete', () => {
  it('needs both an API key and a model for the cloud', () => {
    const cloud = (model: string) => settingsWith({ provider: 'openrouter', model });
    expect(isSetupComplete(cloud('vendor/model'), '', [])).toBe(false);
    expect(isSetupComplete(cloud('  '), 'key', [])).toBe(false);
    expect(isSetupComplete(cloud('vendor/model'), 'key', [])).toBe(true);
  });

  it('needs the chosen model to be downloaded for the local provider', () => {
    const local = settingsWith({ provider: 'webllm', localModel: LOCAL_MODELS[0].id });
    expect(isSetupComplete(local, 'key', [])).toBe(false);
    expect(isSetupComplete(local, '', [LOCAL_MODELS[1].id])).toBe(false);
    expect(isSetupComplete(local, '', [LOCAL_MODELS[0].id])).toBe(true);
  });
});

describe('withDefaults', () => {
  it('returns the defaults when nothing is stored, with the help language of the browser', () => {
    expect(withDefaults(null)).toEqual({ ...DEFAULT_SETTINGS, helpLanguage: helpLanguageFor(navigator.language) });
  });

  it('explains in Turkish in a Turkish browser and in English in any other, on a new install only', () => {
    const language = vi.spyOn(navigator, 'language', 'get');
    language.mockReturnValue('tr-TR');
    expect(withDefaults(null).helpLanguage).toBe('tr');
    language.mockReturnValue('nl-NL');
    expect(withDefaults(null).helpLanguage).toBe('en');
    // Settings saved before: their help language stays, and Turkish where none was saved.
    expect(withDefaults({ helpLanguage: 'tr' }).helpLanguage).toBe('tr');
    expect(withDefaults({ textSize: 'large' }).helpLanguage).toBe('tr');
    language.mockRestore();
  });

  it('reads the help language from a language tag', () => {
    expect(helpLanguageFor('tr')).toBe('tr');
    expect(helpLanguageFor('TR-tr')).toBe('tr');
    expect(helpLanguageFor('en-GB')).toBe('en');
    expect(helpLanguageFor('de')).toBe('en');
    expect(helpLanguageFor(undefined)).toBe('en');
  });

  it('fills in fields missing from older saved settings', () => {
    const merged = withDefaults({ textSize: 'large', limits: { monthlyBudgetUsd: 5 } as Settings['limits'] });
    expect(merged.textSize).toBe('large');
    expect(merged.limits.monthlyBudgetUsd).toBe(5);
    expect(merged.limits.maxCharsPerRequest).toBe(DEFAULT_SETTINGS.limits.maxCharsPerRequest);
    expect(merged.helpLanguage).toBe(DEFAULT_SETTINGS.helpLanguage);
  });

  it('reads both languages at B1 on a new install', () => {
    expect(withDefaults(null)).toMatchObject({ readingLanguages: ['nl', 'en'], levels: { nl: 'B1', en: 'B1' } });
  });

  it('keeps Dutch only, at the same level, for settings saved before English', () => {
    const old = { targetLanguage: 'nl', level: 'A2', helpLanguage: 'en' } as never;
    const merged = withDefaults(old);
    expect(merged.readingLanguages).toEqual(['nl']);
    expect(merged.levels).toEqual({ nl: 'A2', en: 'B1' });
    expect(merged.helpLanguage).toBe('en');
    // The old fields are not written back.
    expect(merged).not.toHaveProperty('targetLanguage');
    expect(merged).not.toHaveProperty('level');
    // Saved settings without any language field were Dutch too.
    expect(withDefaults({ textSize: 'large' }).readingLanguages).toEqual(['nl']);
  });

  it('keeps known reading languages in order, never none, and known levels only', () => {
    expect(withDefaults({ readingLanguages: ['en', 'nl', 'en'] }).readingLanguages).toEqual(['nl', 'en']);
    expect(withDefaults({ readingLanguages: ['en'] }).readingLanguages).toEqual(['en']);
    expect(withDefaults({ readingLanguages: ['de'] as never }).readingLanguages).toEqual(['nl']);
    expect(withDefaults({ readingLanguages: [] }).readingLanguages).toEqual(['nl']);
    expect(withDefaults({ levels: { nl: 'C1', en: 'A2' } as never }).levels).toEqual({ nl: 'B1', en: 'A2' });
    // Never stored: the page's language belongs to ReadingSettings only.
    expect(withDefaults({ language: 'en' } as never)).not.toHaveProperty('language');
  });

  it('gives each page the level of its language', () => {
    const settings = withDefaults({ readingLanguages: ['nl', 'en'], levels: { nl: 'A2', en: 'B2' } });
    expect(readingSettings(settings, 'en')).toMatchObject({ language: 'en', level: 'B2' });
    expect(readingSettings(settings, 'nl')).toMatchObject({ language: 'nl', level: 'A2' });
  });

  it('keeps a known text size and falls back to normal for an unknown one', () => {
    expect(withDefaults(null).textSize).toBe('normal');
    expect(withDefaults({ textSize: 'large' }).textSize).toBe('large');
    expect(withDefaults({ textSize: 'huge' as never }).textSize).toBe('normal');
  });

  it('keeps the chosen colours and starts on automatic, also for settings saved before the colour button', () => {
    expect(withDefaults(null).theme).toBe('auto');
    expect(withDefaults({ textSize: 'large' }).theme).toBe('auto');
    expect(withDefaults({ theme: 'dark' }).theme).toBe('dark');
    expect(withDefaults({ theme: 'blue' as never }).theme).toBe('auto');
  });

  it('keeps the cloud provider of someone who already uses it', () => {
    expect(withDefaults({ provider: 'openrouter', model: 'vendor/model' }).provider).toBe('openrouter');
  });

  it('replaces a local model that is no longer offered', () => {
    expect(withDefaults({ localModel: 'old-model' as Settings['localModel'] }).localModel).toBe(DEFAULT_SETTINGS.localModel);
  });
});

describe('downloadMinutes', () => {
  it('gives a rough range: a fast and a slow home connection', () => {
    expect(downloadMinutes(2_390_000_000)).toEqual({ fast: 3, slow: 16 });
    expect(downloadMinutes(1_080_000_000)).toEqual({ fast: 1, slow: 8 });
    expect(downloadMinutes(10_000_000)).toEqual({ fast: 1, slow: 1 });
  });
});
