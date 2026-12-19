// The side panel keeps every finished answer in storage.session, so the cards
// on the page can still show it once the panel closes (kept-answers.ts).

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { useSimplification } from '@/entrypoints/sidepanel/hooks/useSimplification';
import type { Article } from '@/lib/extract/types';
import { MAX_ANSWERS, answerKey, keptAnswer, rememberAnswer } from '@/lib/page-cards/kept-answers';
import type { ChatMessage } from '@/lib/providers/types';
import { DEFAULT_SETTINGS, readingSettings } from '@/lib/settings/schema';
import { LOCAL_AHEAD_PARAGRAPHS } from '@/lib/simplify/queue';
import { renderHook } from './render-hook';

const asked: string[] = [];
vi.mock('@/lib/local/panel-model', () => ({
  panelModel: {
    chat: async (_model: string, messages: ChatMessage[]) => {
      const text = messages.map((message) => message.content).join('\n');
      const part = /Deel (\d+)\./.exec(text.slice(text.lastIndexOf('Deel ')))?.[1] ?? '?';
      asked.push(part);
      return { text: `${BASE} Dat is goed nieuws. Deel ${part}.`, model: 'local' };
    },
  },
}));

const BASE = 'De gemeente sluit de weg in de zomer af, omdat de brug gerepareerd moet worden';
const blocks = Array.from({ length: 3 }, (_, n) => ({ kind: 'paragraph' as const, text: `${BASE}. Deel ${n}.` }));
const page: Article = { source: 'page', title: 'Brug dicht', url: 'https://www.nos.nl/artikel/1', siteName: null, lang: 'nl', blocks };
const pasted: Article = { source: 'paste', title: 'Tekst', url: null, siteName: null, lang: 'nl', blocks };
const settings = readingSettings({ ...DEFAULT_SETTINGS, provider: 'webllm' }, 'nl');

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
async function settled() {
  for (let i = 0; i < 20; i++) await settle();
}

const keptAnswers = async () =>
  ((await fakeBrowser.storage.session.get('pageCardAnswers')).pageCardAnswers as [string, string][] | undefined) ?? [];

beforeEach(() => {
  fakeBrowser.reset();
  asked.length = 0;
});

describe('answers the side panel keeps', () => {
  it('keeps every finished paragraph of a page, with its site', async () => {
    const panel = await renderHook(() => useSimplification(page, settings, '', true), undefined);
    await settled();
    expect(Object.values(panel.current().states).every((state) => state.status === 'done')).toBe(true);
    const kept = await keptAnswers();
    expect(kept.map(([key]) => key)).toEqual(
      expect.arrayContaining(blocks.map((block) => answerKey(settings, 'https://www.nos.nl', block.text))),
    );
    expect(await keptAnswer(settings, 'https://www.nos.nl', blocks[0]!.text)).toContain('Deel 0.');
    await panel.unmount();
  });

  it('asks nothing again for a paragraph it kept, in a new panel', async () => {
    const first = await renderHook(() => useSimplification(page, settings, '', true), undefined);
    await settled();
    await first.unmount();
    expect(asked).toHaveLength(Math.min(blocks.length, LOCAL_AHEAD_PARAGRAPHS));
    const second = await renderHook(() => useSimplification(page, settings, '', true), undefined);
    await settled();
    expect(asked).toHaveLength(Math.min(blocks.length, LOCAL_AHEAD_PARAGRAPHS));
    expect(second.current().states[0]).toMatchObject({ status: 'done' });
    await second.unmount();
  });

  it('keeps nothing of pasted text', async () => {
    const panel = await renderHook(() => useSimplification(pasted, settings, '', true), undefined);
    await settled();
    expect(asked.length).toBeGreaterThan(0);
    expect(await keptAnswers()).toEqual([]);
    await panel.unmount();
  });

  it('keeps at most the newest answers', () => {
    let answers: [string, string][] = [];
    for (let n = 0; n < MAX_ANSWERS + 5; n++) answers = rememberAnswer(answers, `k${n}`, `t${n}`);
    expect(answers).toHaveLength(MAX_ANSWERS);
    expect(answers[0]?.[0]).toBe('k5');
    // The same text again moves to the end instead of being kept twice.
    answers = rememberAnswer(answers, 'k5', 'new');
    expect(answers.at(-1)).toEqual(['k5', 'new']);
    expect(answers).toHaveLength(MAX_ANSWERS);
  });
});
