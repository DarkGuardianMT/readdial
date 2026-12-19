// Settings shape, defaults and validation.
// Pure module: no browser APIs, so it can be unit-tested and reused by Node scripts.

import { LOCAL_MODELS, isLocalModelId, type LocalModelId } from '../local/models';
import { uiText } from '../i18n';

export const LEVELS = ['A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];

/**
 * Languages the prompts and text checks know: a superset of TARGET_LANGUAGES.
 * A language is here first, so it can be measured (eval/), and becomes a
 * reading language in Settings once the product supports it.
 */
export const PAGE_LANGUAGES = [
  { code: 'nl', label: 'Dutch' },
  { code: 'en', label: 'English' },
] as const;
export type PageLanguage = (typeof PAGE_LANGUAGES)[number]['code'];

/** Languages the user can read in (the text stays in this language). */
export const TARGET_LANGUAGES = [{ code: 'nl', label: 'Dutch' }] as const satisfies readonly (typeof PAGE_LANGUAGES)[number][];
export type TargetLanguage = (typeof TARGET_LANGUAGES)[number]['code'];

/** Languages used to explain words and phrases (the user's own language). */
export const HELP_LANGUAGES = [
  { code: 'tr', label: 'Turkish' },
  { code: 'en', label: 'English' },
] as const;
export type HelpLanguage = (typeof HELP_LANGUAGES)[number]['code'];

export const PROVIDERS = [
  { id: 'webllm', label: 'On this device (free, private)' },
  { id: 'openrouter', label: 'OpenRouter (cloud, your own key)' },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]['id'];

/** Cloud model after "Connect OpenRouter" (measured 2026-12-09: faithful and cheap). */
export const DEFAULT_CLOUD_MODEL = 'google/gemma-4-31b-it';

/** How large the text being read is shown, in the panel and in the card on the page. */
export const TEXT_SIZES = ['small', 'normal', 'large', 'larger'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** The factor each text size multiplies the reading text by. */
export const TEXT_SCALE: Record<TextSize, number> = { small: 0.9, normal: 1, large: 1.15, larger: 1.3 };

export const TOOLBAR_OPENS = ['window', 'panel'] as const;
export type ToolbarOpens = (typeof TOOLBAR_OPENS)[number];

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
  /** The model used when the provider is "webllm". */
  localModel: LocalModelId;
  /** The cloud model, as the provider names it, for example "vendor/model-name". */
  model: string;
  /** Size of the text being read (not of the buttons around it). */
  textSize: TextSize;
  /** Click a paragraph on the page itself to see it simplified there. */
  pageHelp: boolean;
  /** The reader closed the first-use tip about clicking words and paragraphs; it is not shown again. */
  readerTipSeen: boolean;
  /**
   * What the toolbar button opens with a cloud model: a small window (help on
   * the page without the side panel) or the side panel. A local model and an
   * unfinished setup always open the side panel.
   */
  toolbarOpens: ToolbarOpens;
  limits: Limits;
}

export const DEFAULT_SETTINGS: Settings = {
  targetLanguage: 'nl',
  helpLanguage: 'tr',
  level: 'B1',
  // Local first: free, no account, and the text stays on the device.
  provider: 'webllm',
  localModel: LOCAL_MODELS[0].id,
  model: '',
  textSize: 'normal',
  pageHelp: true,
  readerTipSeen: false,
  toolbarOpens: 'window',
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
    errors.model = uiText().settings.errorSpaces;
  }

  for (const key of Object.keys(LIMIT_RANGES) as (keyof Limits)[]) {
    const value = settings.limits[key];
    const { min, max } = LIMIT_RANGES[key];
    if (!Number.isFinite(value)) {
      errors[key] = uiText().settings.errorNumber;
    } else if (value < min || value > max) {
      errors[key] = uiText().settings.errorRange(min, max);
    } else if (key !== 'monthlyBudgetUsd' && !Number.isInteger(value)) {
      errors[key] = uiText().settings.errorWhole;
    }
  }

  return errors;
}

export function hasErrors(errors: SettingsErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** True when the extension has what it needs to call a model. */
export function isSetupComplete(
  settings: Settings,
  apiKey: string,
  downloadedModels: readonly LocalModelId[],
): boolean {
  if (settings.provider === 'webllm') return downloadedModels.includes(settings.localModel);
  return apiKey.trim() !== '' && settings.model.trim() !== '';
}

/** The cloud provider, with the default model unless the reader picked one. */
export function withCloudDefaults(settings: Settings): Settings {
  return { ...settings, provider: 'openrouter', model: settings.model.trim() || DEFAULT_CLOUD_MODEL };
}

/** Names the provider and model in use; results from different ones never mix. */
export function activeModelKey(settings: Settings): string {
  return `${settings.provider}:${settings.provider === 'webllm' ? settings.localModel : settings.model}`;
}

/**
 * Merge stored data over the defaults so settings saved by an older version
 * (with missing fields) still load as a complete object.
 */
export function withDefaults(stored: Partial<Settings> | null | undefined): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    // A model that a later version no longer offers.
    localModel: isLocalModelId(stored?.localModel) ? stored.localModel : DEFAULT_SETTINGS.localModel,
    textSize: TEXT_SIZES.includes(stored?.textSize as TextSize) ? (stored?.textSize as TextSize) : DEFAULT_SETTINGS.textSize,
    toolbarOpens: TOOLBAR_OPENS.includes(stored?.toolbarOpens as ToolbarOpens)
      ? (stored?.toolbarOpens as ToolbarOpens)
      : DEFAULT_SETTINGS.toolbarOpens,
    limits: { ...DEFAULT_SETTINGS.limits, ...stored?.limits },
  };
}

/**
 * Whether the toolbar button opens the small window. Only once a model is set
 * up (a downloaded local model, or a cloud key): setup happens in the side panel.
 */
export function toolbarOpensWindow(settings: Settings, setupComplete: boolean): boolean {
  return setupComplete && settings.toolbarOpens === 'window';
}
