import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { usePhraseHelp } from '@/entrypoints/sidepanel/hooks/usePhraseHelp';
import { useSimplification } from '@/entrypoints/sidepanel/hooks/useSimplification';
import type { Article } from '@/lib/extract/types';
import { answerKey, answersItem } from '@/lib/page-cards/kept-answers';
import { allowCloudSite } from '@/lib/settings/cloud-sites';
import { DEFAULT_SETTINGS, readingSettings, type ReadingSettings } from '@/lib/settings/schema';
import { renderHook } from './render-hook';

const TEXT = 'De gemeente sluit de weg in de zomer af, omdat de brug gerepareerd moet worden.';
const article: Article = {
  source: 'page',
  title: 'Brug dicht',
  url: 'https://www.nos.nl/artikel/1',
  siteName: null,
  lang: 'nl',
  blocks: [{ kind: 'paragraph', text: TEXT }],
};
const settings = readingSettings({ ...DEFAULT_SETTINGS, provider: 'openrouter', model: 'vendor/model-a' }, 'nl');

/** A request the panel sent, answered by the test. */
interface Sent {
  key: string;
  body: string;
  signal: AbortSignal;
  answer: (content: string) => Promise<void>;
}
let sent: Sent[] = [];

beforeEach(async () => {
  fakeBrowser.reset();
  await allowCloudSite('openrouter', 'https://www.nos.nl');
  sent = [];
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init.signal as AbortSignal;
      signal.addEventListener('abort', () => reject(signal.reason));
      sent.push({
        key: (init.headers as Record<string, string>).Authorization ?? '',
        body: String(init.body),
        signal,
        answer: (content) =>
          act(async () => {
            resolve(Response.json({ model: 'm', choices: [{ message: { content } }], usage: { cost: 0.0001 } }));
            await settled();
          }),
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

/** Lets storage, locks and promises finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));
const wait = () => act(settled);

interface Props {
  settings: ReadingSettings;
  apiKey: string;
}
const renderPanel = (props: Props) =>
  renderHook((now: Props) => {
    const simplification = useSimplification(article, now.settings, now.apiKey, true);
    const phraseHelp = usePhraseHelp(simplification.provider, now.settings, article, now.apiKey);
    return { simplification, phraseHelp };
  }, props);

describe('another API key while requests are on their way', () => {
  it('stops the requests with the old key and simplifies the paragraph with the new one', async () => {
    const panel = await renderPanel({ settings, apiKey: 'old' });
    await wait();
    expect(sent.map(({ key }) => key)).toEqual(['Bearer old']);

    await panel.rerender({ settings, apiKey: 'new' });
    await wait();
    expect(sent[0]?.signal.aborted).toBe(true);
    expect(sent.map(({ key }) => key)).toEqual(['Bearer old', 'Bearer new']);

    await sent[1]?.answer('De weg gaat in de zomer dicht, want de brug wordt gerepareerd.');
    expect(panel.current().simplification.states[0]).toMatchObject({ status: 'done' });
    await panel.unmount();
  });

  it('keeps finished paragraphs', async () => {
    const panel = await renderPanel({ settings, apiKey: 'old' });
    await wait();
    await sent[0]?.answer('De weg gaat in de zomer dicht, want de brug wordt gerepareerd.');
    await panel.rerender({ settings, apiKey: 'new' });
    await wait();
    expect(panel.current().simplification.states[0]).toMatchObject({ status: 'done' });
    expect(sent).toHaveLength(1);
    await panel.unmount();
  });

  it('stops a phrase lookup too, and a later click asks again', async () => {
    const panel = await renderPanel({ settings, apiKey: 'old' });
    await wait();
    act(() => panel.current().phraseHelp.analyze(TEXT, 3));
    await wait();
    expect(sent).toHaveLength(2);

    await panel.rerender({ settings, apiKey: 'new' });
    await wait();
    expect(sent[1]?.signal.aborted).toBe(true);
    expect(panel.current().phraseHelp.get(TEXT)).toBeUndefined();
    await panel.unmount();
  });
});

describe('a click in the side panel on a word that is in its sentence more than once', () => {
  it('says which one was clicked', async () => {
    const panel = await renderPanel({ settings, apiKey: 'key' });
    await wait();
    act(() => panel.current().phraseHelp.analyze(TEXT, TEXT.indexOf('de zomer')));
    await wait();
    expect(sent[1]?.body).toContain('sluit de weg in [de] zomer af');
    await panel.unmount();
  });

  it.each([['ollama', true], ['webllm', false]] as const)('asks a model on this computer: %s', async (id, shown) => {
    const chat = vi.fn(async (_messages: { content: string }[]) => ({ text: '{"phrases":[]}', model: 'm' }));
    const provider = { id, label: 'l', sendsTextOffDevice: false, chat } as never;
    const local = readingSettings({ ...DEFAULT_SETTINGS, provider: id, ollamaModel: 'qwen3.5:4b' }, 'nl');
    const panel = await renderHook(() => usePhraseHelp(provider, local, article, ''), undefined);
    act(() => panel.current().analyze(TEXT, TEXT.indexOf('de zomer')));
    await wait();
    expect(chat.mock.calls[0]?.[0][1]?.content.includes('[de] zomer')).toBe(shown);
    await panel.unmount();
  });
});

describe('other settings while requests are on their way', () => {
  it('stops a phrase lookup in the old help language', async () => {
    const panel = await renderPanel({ settings, apiKey: 'key' });
    await wait();
    act(() => panel.current().phraseHelp.analyze(TEXT, 3));
    await wait();
    await panel.rerender({ settings: { ...settings, helpLanguage: 'en' }, apiKey: 'key' });
    await wait();
    expect(sent[1]?.signal.aborted).toBe(true);
    // Simplifying has nothing to do with the help language.
    expect(sent[0]?.signal.aborted).toBe(false);
    await panel.unmount();
  });

  it('applies a lower budget to the second question of a paragraph', async () => {
    const panel = await renderPanel({ settings, apiKey: 'key' });
    await wait();
    const limits = { ...settings.limits, monthlyBudgetUsd: 0 };
    await panel.rerender({ settings: { ...settings, limits }, apiKey: 'key' });
    // A year that is not in the paragraph: the model would be asked again.
    await sent[0]?.answer('De weg gaat in de zomer van 2031 dicht, want de brug wordt gerepareerd.');
    expect(sent).toHaveLength(1);
    expect(panel.current().simplification.states[0]).toMatchObject({ status: 'error' });
    await panel.unmount();
  });
});

describe('answers the small window already made', () => {
  it('shows them in the side panel at once, without asking the model again', async () => {
    const simplified = 'De weg gaat in de zomer dicht, want de brug wordt gerepareerd.';
    await answersItem.setValue([[answerKey(settings, 'https://www.nos.nl', TEXT), simplified]]);
    const panel = await renderPanel({ settings, apiKey: 'key' });
    await wait();
    expect(sent).toHaveLength(0);
    expect(panel.current().simplification.states[0]).toMatchObject({ status: 'done', text: simplified });
    await panel.unmount();
  });

  it('asks the model when the small window made it at another level', async () => {
    await answersItem.setValue([[answerKey({ ...settings, level: 'A2' }, 'https://www.nos.nl', TEXT), 'Kort.']]);
    const panel = await renderPanel({ settings, apiKey: 'key' });
    await wait();
    expect(sent).toHaveLength(1);
    await panel.unmount();
  });
});
