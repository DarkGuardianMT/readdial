// Chrome's built-in Translator (Chrome 138 and newer, desktop only). It needs
// no permission, but the first use has to follow a click, and Chrome may have
// to download the languages first.

import type { HelpLanguage, TargetLanguage } from '../settings/schema';

export interface Translator {
  translate(text: string): Promise<string>;
  destroy(): void;
}

/** TypeScript does not know this API yet. */
export interface TranslatorApi {
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
    signal?: AbortSignal;
    monitor?: (monitor: EventTarget) => void;
  }): Promise<Translator>;
}

export interface LanguagePair {
  from: TargetLanguage;
  to: HelpLanguage;
}

/** Null in browsers without the Translator. */
export function chromeTranslatorApi(): TranslatorApi | null {
  return (globalThis as { Translator?: TranslatorApi }).Translator ?? null;
}

/** Any two language codes, e.g. "en" to "tr" for meanings a model wrote in English. */
export interface AnyLanguagePair {
  from: string;
  to: string;
}

export function openTranslator(
  api: TranslatorApi,
  { from, to }: AnyLanguagePair,
  options: { onProgress?: (progress: number) => void; signal?: AbortSignal } = {},
): Promise<Translator> {
  return api.create({
    sourceLanguage: from,
    targetLanguage: to,
    ...(options.signal ? { signal: options.signal } : {}),
    monitor: (monitor) =>
      monitor.addEventListener('downloadprogress', (event) => options.onProgress?.((event as ProgressEvent).loaded)),
  });
}

export type TranslationState =
  /** Progress is there only while Chrome downloads the languages. */
  | { status: 'preparing'; progress?: number }
  | { status: 'translating' }
  | { status: 'done'; text: string }
  | { status: 'error' };

interface Download {
  ready: boolean;
  progress?: number | undefined;
}

/**
 * Translates sentences and remembers the results. One translator per language
 * pair stays open, because opening it can take many seconds and translating a
 * sentence takes about a tenth of one.
 */
export class SentenceTranslations {
  private readonly states = new Map<string, TranslationState>();
  private readonly translators = new Map<string, { opening: Promise<Translator>; download: Download }>();

  constructor(
    private readonly api: TranslatorApi,
    private readonly onChange: () => void,
  ) {}

  get(sentence: string, pair: LanguagePair): TranslationState | undefined {
    const state = this.states.get(key(sentence, pair));
    if (state?.status !== 'preparing') return state;
    // The download is shared by every sentence that waits for it.
    const progress = this.translators.get(pairKey(pair))?.download.progress;
    return progress === undefined ? state : { ...state, progress };
  }

  /** Does nothing for a sentence that is done or on its way; an error is tried again. */
  async translate(sentence: string, pair: LanguagePair): Promise<void> {
    const before = this.states.get(key(sentence, pair));
    if (before && before.status !== 'error') return;
    const set = (state: TranslationState) => {
      this.states.set(key(sentence, pair), state);
      this.onChange();
    };
    try {
      // No await before this: Chrome wants the click that led here to be recent.
      const opening = this.open(pair);
      if (!this.translators.get(pairKey(pair))?.download.ready) set({ status: 'preparing' });
      const translator = await opening;
      set({ status: 'translating' });
      const text = (await translator.translate(sentence)).trim();
      set(text ? { status: 'done', text } : { status: 'error' });
    } catch {
      set({ status: 'error' });
    }
  }

  /**
   * Translates a short text with the same open translators, without keeping
   * the result (phrase help keeps it). Rejects when the translator cannot open.
   */
  async text(text: string, pair: AnyLanguagePair): Promise<string> {
    const translator = await this.open(pair);
    return (await translator.translate(text)).trim();
  }

  /** Opens translators now: Chrome wants the click that led here to be recent. */
  prepare(pairs: AnyLanguagePair[]): void {
    for (const pair of pairs) this.open(pair).catch(() => {});
  }

  private open(pair: AnyLanguagePair): Promise<Translator> {
    const id = pairKey(pair);
    const existing = this.translators.get(id);
    if (existing) return existing.opening;
    const download: Download = { ready: false };
    const opening = openTranslator(this.api, pair, {
      onProgress: (progress) => {
        // Chrome also reports 0 and 1 when there is nothing to download.
        download.progress = progress > 0 && progress < 1 ? progress : undefined;
        this.onChange();
      },
    });
    this.translators.set(id, { opening, download });
    opening.then(
      () => (download.ready = true),
      // The next click tries again.
      () => this.translators.delete(id),
    );
    return opening;
  }
}

function pairKey({ from, to }: AnyLanguagePair): string {
  return `${from}>${to}`;
}

function key(sentence: string, pair: LanguagePair): string {
  return `${pairKey(pair)}|${sentence}`;
}
