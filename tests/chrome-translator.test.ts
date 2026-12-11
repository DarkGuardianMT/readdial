import { describe, expect, it, vi } from 'vitest';
import { SentenceTranslations, type Translator, type TranslatorApi } from '../src/lib/translate/chrome-translator';

const PAIR = { from: 'nl', to: 'tr' } as const;
const settle = () => new Promise((resolve) => setTimeout(resolve));

function fakeApi(translate: Translator['translate'] = async (text) => `<${text}>`) {
  let monitor: EventTarget | undefined;
  let finish: { resolve: (translator: Translator) => void; reject: (error: unknown) => void };
  const create = vi.fn<TranslatorApi['create']>((options) => {
    monitor = new EventTarget();
    options.monitor?.(monitor);
    // As early as possible: before create() has returned.
    monitor.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0.1 }));
    return new Promise((resolve, reject) => (finish = { resolve, reject }));
  });
  return {
    api: { create },
    create,
    open: () => finish.resolve({ translate, destroy() {} }),
    fail: () => finish.reject(new Error('NotAllowedError')),
    progress: (loaded: number) => monitor?.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded })),
  };
}

describe('SentenceTranslations', () => {
  it('opens the translator in the same turn as the click', () => {
    const { api, create } = fakeApi();
    void new SentenceTranslations(api, () => {}).translate('Hallo.', PAIR);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'nl', targetLanguage: 'tr' }));
  });

  it('shows the download, then the translation, and tells the panel', async () => {
    const fake = fakeApi();
    const onChange = vi.fn();
    const translations = new SentenceTranslations(fake.api, onChange);
    void translations.translate('Hallo.', PAIR);
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'preparing', progress: 0.1 });
    fake.progress(0);
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'preparing' });
    fake.progress(0.4);
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'preparing', progress: 0.4 });
    fake.progress(1);
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'preparing' });
    onChange.mockClear();
    fake.open();
    await settle();
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'done', text: '<Hallo.>' });
    expect(onChange).toHaveBeenCalled();
  });

  it('opens one translator per language pair and translates a sentence once', async () => {
    const translate = vi.fn(async (text: string) => `<${text}>`);
    const fake = fakeApi(translate);
    const translations = new SentenceTranslations(fake.api, () => {});
    void translations.translate('Een.', PAIR);
    void translations.translate('Een.', PAIR);
    void translations.translate('Twee.', PAIR);
    fake.open();
    await settle();
    await translations.translate('Een.', PAIR);
    expect(fake.create).toHaveBeenCalledTimes(1);
    expect(translate.mock.calls).toEqual([['Een.'], ['Twee.']]);
    void translations.translate('Een.', { from: 'nl', to: 'en' });
    expect(fake.create).toHaveBeenCalledTimes(2);
  });

  it('tries again after Chrome refused to open the translator', async () => {
    const fake = fakeApi();
    const translations = new SentenceTranslations(fake.api, () => {});
    void translations.translate('Hallo.', PAIR);
    fake.fail();
    await settle();
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'error' });
    void translations.translate('Hallo.', PAIR);
    fake.open();
    await settle();
    expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'done', text: '<Hallo.>' });
  });

  it('reports an empty or failed translation as an error', async () => {
    for (const translate of [async () => ' ', async () => Promise.reject(new Error('quota'))]) {
      const fake = fakeApi(translate);
      const translations = new SentenceTranslations(fake.api, () => {});
      void translations.translate('Hallo.', PAIR);
      fake.open();
      await settle();
      expect(translations.get('Hallo.', PAIR)).toEqual({ status: 'error' });
    }
  });
});
