import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  hasErrors,
  isSetupComplete,
  validateSettings,
  withDefaults,
  type Settings,
} from '@/lib/settings/schema';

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

describe('isSetupComplete', () => {
  it('needs both an API key and a model', () => {
    expect(isSetupComplete(settingsWith({ model: 'vendor/model' }), '')).toBe(false);
    expect(isSetupComplete(settingsWith({ model: '  ' }), 'key')).toBe(false);
    expect(isSetupComplete(settingsWith({ model: 'vendor/model' }), 'key')).toBe(true);
  });
});

describe('withDefaults', () => {
  it('returns the defaults when nothing is stored', () => {
    expect(withDefaults(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('fills in fields missing from older saved settings', () => {
    const merged = withDefaults({ level: 'A2', limits: { monthlyBudgetUsd: 5 } as Settings['limits'] });
    expect(merged.level).toBe('A2');
    expect(merged.limits.monthlyBudgetUsd).toBe(5);
    expect(merged.limits.maxCharsPerRequest).toBe(DEFAULT_SETTINGS.limits.maxCharsPerRequest);
    expect(merged.helpLanguage).toBe(DEFAULT_SETTINGS.helpLanguage);
  });
});
