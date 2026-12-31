// Settings shape, defaults and validation.
// Pure module: no browser APIs, so it can be unit-tested and reused by Node scripts.

import { LOCAL_MODELS, isLocalModelId, type LocalModelId } from '../local/models';
import { CHATGPT_MODEL, CHATGPT_MODEL_LABEL } from '../providers/chatgpt-model';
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

/** Languages the user can read in (the text stays in this language), in the order Settings lists them. */
export const TARGET_LANGUAGES = [
  { code: 'nl', label: 'Dutch' },
  { code: 'en', label: 'English' },
] as const satisfies readonly (typeof PAGE_LANGUAGES)[number][];
export type TargetLanguage = (typeof TARGET_LANGUAGES)[number]['code'];

export function isTargetLanguage(value: unknown): value is TargetLanguage {
  return TARGET_LANGUAGES.some((lang) => lang.code === value);
}

export function isPageLanguage(value: unknown): value is PageLanguage {
  return PAGE_LANGUAGES.some((lang) => lang.code === value);
}

/** Languages used to explain words and phrases (the user's own language). */
export const HELP_LANGUAGES = [
  { code: 'tr', label: 'Turkish' },
  { code: 'en', label: 'English' },
] as const;
export type HelpLanguage = (typeof HELP_LANGUAGES)[number]['code'];

export function isHelpLanguage(value: unknown): value is HelpLanguage {
  return HELP_LANGUAGES.some((lang) => lang.code === value);
}

/**
 * The help language for a new install: Turkish in a Turkish browser, English
 * in any other. `browserLanguage` is a language tag such as "tr-TR".
 */
export function helpLanguageFor(browserLanguage: string | undefined): HelpLanguage {
  return browserLanguage?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

/** The browser's language, where there is one. */
function browserLanguage(): string | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.language;
}

export const PROVIDERS = [
  { id: 'webllm', label: 'On this device (free, private)' },
  { id: 'ollama', label: 'Ollama (on this device, free)' },
  { id: 'chatgpt', label: 'ChatGPT (cloud, your own plan)' },
  { id: 'openrouter', label: 'OpenRouter (cloud, your own key)' },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]['id'];

/** Whether the text leaves this computer. Every provider has to say so here. */
const SENDS_TEXT_AWAY: Record<ProviderId, boolean> = {
  webllm: false,
  ollama: false, // Its cloud models are never used (see providers/ollama.ts).
  chatgpt: true,
  openrouter: true,
};

/** Whether this provider is a cloud. An unknown one counts as cloud: the stricter rules then apply. */
export function isCloud(providerId: string): boolean {
  return !Object.hasOwn(SENDS_TEXT_AWAY, providerId) || SENDS_TEXT_AWAY[providerId as ProviderId];
}

/**
 * Whether the model in use runs on this computer: the text stays here, so no
 * site needs a yes; it costs nothing, so it works ahead of the reader; and it
 * answers one request at a time.
 */
export function runsOnDevice(settings: Pick<Settings, 'provider'>): boolean {
  return !isCloud(settings.provider);
}

/**
 * Whether the model in use is the one inside the browser (WebLLM): downloaded
 * by ReadDial, run in the hidden page, in this computer's graphics memory.
 */
export function usesBuiltInModel(settings: Pick<Settings, 'provider'>): boolean {
  return settings.provider === 'webllm';
}

/** Cloud model after "Connect OpenRouter" (measured 2026-12-09: faithful and cheap). */
export const DEFAULT_CLOUD_MODEL = 'google/gemma-4-31b-it';

/** How large the text being read is shown, in the panel and in the card on the page. */
export const TEXT_SIZES = ['small', 'normal', 'large', 'larger'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** The factor each text size multiplies the reading text by. */
export const TEXT_SCALE: Record<TextSize, number> = { small: 0.9, normal: 1, large: 1.15, larger: 1.3 };

export const TOOLBAR_OPENS = ['window', 'panel'] as const;
export type ToolbarOpens = (typeof TOOLBAR_OPENS)[number];

/**
 * ReadDial's colours: "auto" follows the computer in the panel and the site
 * in the card on the page; "light" and "dark" set both. In this order the
 * button in the panel's top row goes through them.
 */
export const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface Limits {
  /** Hard stop for cloud spending per calendar month, in US dollars. */
  monthlyBudgetUsd: number;
  /** Longest text sent to a model in one request, in characters. */
  maxCharsPerRequest: number;
  /** Most paragraphs simplified for one page. */
  maxParagraphsPerPage: number;
}

export interface Settings {
  /**
   * The languages the reader reads, at least one, in TARGET_LANGUAGES order.
   * Each page is simplified in the one it is written in (see
   * extract/page-language.ts); a page in none of them is held back until the
   * reader asks for it anyway.
   */
  readingLanguages: TargetLanguage[];
  helpLanguage: HelpLanguage;
  /** The reader's level in each language (Dutch A2 and English B2, say). */
  levels: Record<PageLanguage, Level>;
  provider: ProviderId;
  /** The model used when the provider is "webllm". */
  localModel: LocalModelId;
  /** The model used when the provider is "ollama", as Ollama names it ("qwen3.5:4b"); '' when none was chosen. */
  ollamaModel: string;
  /** The OpenRouter model, as OpenRouter names it, for example "vendor/model-name". */
  model: string;
  /** Size of the text being read (not of the buttons around it). */
  textSize: TextSize;
  /** Light or dark colours, or "auto" (see THEMES). */
  theme: Theme;
  /** Click a paragraph on the page itself to see it simplified there. */
  pageHelp: boolean;
  /**
   * The reader went past the last step of setup, which shows how to read
   * (click a paragraph, click a word); it is not shown again. The name is from
   * the small tip that taught the same before 2026-12-19.
   */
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
  // A new install reads both (user decision, 2026-12-19); settings saved
  // before English keep Dutch only (see withDefaults).
  readingLanguages: ['nl', 'en'],
  // For settings stored without a help language, as before. A new install
  // (nothing stored) follows the browser's language instead (see withDefaults).
  helpLanguage: 'tr',
  levels: { nl: 'B1', en: 'B1' },
  // Local first: free, no account, and the text stays on the device.
  provider: 'webllm',
  localModel: LOCAL_MODELS[0].id,
  ollamaModel: '',
  model: '',
  textSize: 'normal',
  theme: 'auto',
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

/**
 * Whether the chosen model on this computer is there: downloaded into Chrome,
 * or picked from Ollama's list. Whether Ollama runs now shows when it is asked.
 */
export function hasModelOnDevice(
  settings: Pick<Settings, 'provider' | 'localModel' | 'ollamaModel'>,
  downloadedModels: readonly LocalModelId[],
): boolean {
  return usesBuiltInModel(settings) ? downloadedModels.includes(settings.localModel) : settings.ollamaModel !== '';
}

/** True when the extension has what it needs to call a model. */
export function isSetupComplete(
  settings: Settings,
  /** Of the chosen provider (see credential.ts). */
  credential: string,
  downloadedModels: readonly LocalModelId[],
): boolean {
  if (runsOnDevice(settings)) return hasModelOnDevice(settings, downloadedModels);
  return credential.trim() !== '' && cloudModelName(settings) !== '';
}

/**
 * Whether the reader already chose a model, so an incomplete setup goes on at
 * the step for that model instead of from the start: setup was finished
 * before, a model, a key or a ChatGPT connection is here, or another way than
 * the model in Chrome was chosen. A model picked in
 * Settings that is not downloaded yet, say, only needs its download.
 */
export function setupGoesOn(
  settings: Settings,
  /** A cloud key or a ChatGPT connection is here, whichever provider is chosen. */
  cloudReady: boolean,
  downloadedModels: readonly LocalModelId[],
): boolean {
  return settings.readerTipSeen || downloadedModels.length > 0 || cloudReady || !usesBuiltInModel(settings);
}

/** OpenRouter, with the default model unless the reader picked one. */
export function withCloudDefaults(settings: Settings): Settings {
  return { ...settings, provider: 'openrouter', model: settings.model.trim() || DEFAULT_CLOUD_MODEL };
}

/** Names the provider and model in use; results from different ones never mix. */
export function activeModelKey(settings: Settings): string {
  const models: Record<ProviderId, string> = {
    webllm: settings.localModel,
    ollama: settings.ollamaModel,
    chatgpt: CHATGPT_MODEL,
    openrouter: settings.model,
  };
  const model = models[settings.provider];
  return `${settings.provider}:${model}`;
}

/** The cloud model's name as the reader sees it; '' when none is chosen. */
export function cloudModelName(settings: Pick<Settings, 'provider' | 'model'>): string {
  return settings.provider === 'chatgpt' ? CHATGPT_MODEL_LABEL : settings.model.trim();
}

/** Settings as stored by a version before English: one reading language and one level. */
interface OldSettings {
  targetLanguage?: unknown;
  level?: unknown;
  /** Never stored on purpose: the page's language in ReadingSettings. */
  language?: unknown;
}

const isLevel = (value: unknown): value is Level => LEVELS.includes(value as Level);

/** The reading languages in TARGET_LANGUAGES order, without unknown or repeated ones. */
export function normalizeReadingLanguages(languages: readonly unknown[]): TargetLanguage[] {
  return TARGET_LANGUAGES.map((lang) => lang.code).filter((code) => languages.includes(code));
}

/**
 * The settings for one page or text: with the language it is simplified in
 * and the reader's level in that language. Never stored.
 */
export interface ReadingSettings extends Settings {
  language: PageLanguage;
  level: Level;
}

export function readingSettings(settings: Settings, language: PageLanguage): ReadingSettings {
  return { ...settings, language, level: settings.levels[language] };
}

/**
 * Merge stored data over the defaults so settings saved by an older version
 * (with missing fields) still load as a complete object. Settings from before
 * English (one `targetLanguage` and one `level`) become that one reading
 * language at that level, and the old fields are dropped; nothing stored at
 * all is a new install, whose help language follows the browser's language.
 */
export function withDefaults(stored: (Partial<Settings> & OldSettings) | null | undefined): Settings {
  const { targetLanguage: oldLanguage, level: oldLevel, language: _reading, ...rest } = stored ?? {};
  const reading = normalizeReadingLanguages(Array.isArray(rest.readingLanguages) ? rest.readingLanguages : []);
  const levels: Record<PageLanguage, Level> = { ...DEFAULT_SETTINGS.levels };
  for (const { code } of PAGE_LANGUAGES) {
    const level = rest.levels?.[code];
    if (isLevel(level)) levels[code] = level;
  }
  if (!rest.levels && isLevel(oldLevel)) levels[isTargetLanguage(oldLanguage) ? oldLanguage : 'nl'] = oldLevel;
  return {
    ...DEFAULT_SETTINGS,
    ...rest,
    readingLanguages:
      reading.length > 0
        ? reading
        : stored
          ? [isTargetLanguage(oldLanguage) ? oldLanguage : 'nl']
          : [...DEFAULT_SETTINGS.readingLanguages],
    levels,
    helpLanguage: isHelpLanguage(stored?.helpLanguage)
      ? stored.helpLanguage
      : stored
        ? DEFAULT_SETTINGS.helpLanguage
        : helpLanguageFor(browserLanguage()),
    // A model that a later version no longer offers.
    localModel: isLocalModelId(stored?.localModel) ? stored.localModel : DEFAULT_SETTINGS.localModel,
    ollamaModel: typeof stored?.ollamaModel === 'string' ? stored.ollamaModel : DEFAULT_SETTINGS.ollamaModel,
    textSize: TEXT_SIZES.includes(stored?.textSize as TextSize) ? (stored?.textSize as TextSize) : DEFAULT_SETTINGS.textSize,
    theme: THEMES.includes(stored?.theme as Theme) ? (stored?.theme as Theme) : DEFAULT_SETTINGS.theme,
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
