// Settings shape, defaults and validation.
// Pure module: no browser APIs, so it can be unit-tested and reused by Node scripts.

export const LEVELS = ['A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];

/** Languages the user can read in (the text stays in this language). */
export const TARGET_LANGUAGES = [{ code: 'nl', label: 'Dutch' }] as const;
export type TargetLanguage = (typeof TARGET_LANGUAGES)[number]['code'];

/** Languages used to explain words and phrases (the user's own language). */
export const HELP_LANGUAGES = [
  { code: 'tr', label: 'Turkish' },
  { code: 'en', label: 'English' },
] as const;
export type HelpLanguage = (typeof HELP_LANGUAGES)[number]['code'];

export const PROVIDERS = [{ id: 'openrouter', label: 'OpenRouter (cloud, your own key)' }] as const;
export type ProviderId = (typeof PROVIDERS)[number]['id'];

export interface Limits {
  /** Hard stop for cloud spending per calendar month, in US dollars. */
  monthlyBudgetUsd: number;
  /** Longest text sent to a model in one request, in characters. */
  maxCharsPerRequest: number;
  /** Most paragraphs simplified for one page. */
  maxParagraphsPerPage: number;
}

export interface Settings {
  targetLanguage: TargetLanguage;
  helpLanguage: HelpLanguage;
  level: Level;
  provider: ProviderId;
  /** Model id as the provider names it, for example "vendor/model-name". */
  model: string;
  limits: Limits;
}

export const DEFAULT_SETTINGS: Settings = {
  targetLanguage: 'nl',
  helpLanguage: 'tr',
  level: 'B1',
  provider: 'openrouter',
  model: '',
  limits: {
    monthlyBudgetUsd: 2,
    maxCharsPerRequest: 2000,
    maxParagraphsPerPage: 40,
  },
};

/** Allowed ranges for the numeric limits, used by both validation and the form. */
export const LIMIT_RANGES: Record<keyof Limits, { min: number; max: number; step: number }> = {
  monthlyBudgetUsd: { min: 0, max: 100, step: 0.5 },
  maxCharsPerRequest: { min: 200, max: 20000, step: 100 },
  maxParagraphsPerPage: { min: 1, max: 200, step: 1 },
};

export type SettingsErrors = Partial<Record<'model' | keyof Limits, string>>;

export function validateSettings(settings: Settings): SettingsErrors {
  const errors: SettingsErrors = {};

  const model = settings.model.trim();
  if (model !== '' && /\s/.test(model)) {
    errors.model = 'Model id cannot contain spaces.';
  }

  for (const key of Object.keys(LIMIT_RANGES) as (keyof Limits)[]) {
    const value = settings.limits[key];
    const { min, max } = LIMIT_RANGES[key];
    if (!Number.isFinite(value)) {
      errors[key] = 'Enter a number.';
    } else if (value < min || value > max) {
      errors[key] = `Must be between ${min} and ${max}.`;
    } else if (key !== 'monthlyBudgetUsd' && !Number.isInteger(value)) {
      errors[key] = 'Must be a whole number.';
    }
  }

  return errors;
}

export function hasErrors(errors: SettingsErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** True when the extension has what it needs to call a model. */
export function isSetupComplete(settings: Settings, apiKey: string): boolean {
  return apiKey.trim() !== '' && settings.model.trim() !== '';
}

/**
 * Merge stored data over the defaults so settings saved by an older version
 * (with missing fields) still load as a complete object.
 */
export function withDefaults(stored: Partial<Settings> | null | undefined): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    limits: { ...DEFAULT_SETTINGS.limits, ...stored?.limits },
  };
}
