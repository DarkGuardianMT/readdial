// Each tab has its own side panel, and one in a tab the reader left leaves the
// graphics card alone (src/lib/panel-tab.ts).

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { Article } from '@/lib/extract/types';
import type { ChatMessage, ChatOptions } from '@/lib/providers/types';
import { DEFAULT_SETTINGS, readingSettings } from '@/lib/settings/schema';
import { PanelInFront, openTabPanel, panelPath, tabOfPanel, tabPanelOpen } from '@/lib/panel-tab';
import { renderHook } from './render-hook';

const front = vi.hoisted(() => ({ value: true, listeners: new Set<() => void>() }));
vi.mock('@/lib/panel-tab', async (original) => ({
  ...(await original<object>()),
  panelInFront: {
    get: () => front.value,
    subscribe: (listener: () => void) => {
      front.listeners.add(listener);
      return () => front.listeners.delete(listener);
    },
  },
}));

interface Asked {
  part: string;
  priority: string | undefined;
  aborted: () => boolean;
  answer: () => void;
}
const asked: Asked[] = [];
vi.mock('@/lib/local/panel-model', () => ({
  panelModel: {
    chat: (_model: string, messages: ChatMessage[], options: ChatOptions) =>
      new Promise((resolve, reject) => {
        const text = messages.map((message) => message.content).join('\n');
        const part = /Deel (\d+)\./.exec(text.slice(text.lastIndexOf('Deel ')))?.[1] ?? '?';
        options.signal?.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')));
        asked.push({
          part,
          priority: options.priority,
          aborted: () => options.signal?.aborted ?? false,
          answer: () => resolve({ text: `${BASE}. Deel ${part}.`, model: 'local' }),
        });
      }),
  },
}));

const BASE = 'De gemeente sluit de weg in de zomer af, omdat de brug gerepareerd moet worden';
const page: Article = {
  source: 'page',
  title: 'Brug dicht',
  url: 'https://www.nos.nl/artikel/1',
  siteName: null,
  lang: 'nl',
  blocks: Array.from({ length: 4 }, (_, n) => ({ kind: 'paragraph' as const, text: `${BASE}. Deel ${n}.` })),
};
const local = readingSettings({ ...DEFAULT_SETTINGS, provider: 'webllm' }, 'nl');

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function setFront(value: boolean) {
  await act(async () => {
    front.value = value;
    for (const listener of front.listeners) listener();
  });
  await settle();
}

beforeEach(() => {
  fakeBrowser.reset();
  asked.length = 0;
  front.value = true;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a tab’s side panel', () => {
  it('names its tab in its address', () => {
    expect(tabOfPanel(`chrome-extension://abc/${panelPath(12)}`)).toBe(12);
    expect(tabOfPanel('chrome-extension://abc/sidepanel.html')).toBeUndefined();
  });

  it('opens straight from the click, for that tab only', () => {
    const calls: unknown[] = [];
    Object.assign(fakeBrowser, {
      sidePanel: {
        setOptions: async (options: unknown) => void calls.push(options),
        open: async (options: unknown) => void calls.push(options),
      },
    });
    void openTabPanel(7);
    // Both calls were made before anything was awaited: Chrome opens a panel only within the click.
    expect(calls).toEqual([{ tabId: 7, path: 'sidepanel.html?tab=7', enabled: true }, { tabId: 7 }]);
  });

  it('is found by its address, not by its window', async () => {
    Object.assign(fakeBrowser.runtime, {
      getContexts: async () => [{ documentUrl: 'chrome-extension://abc/sidepanel.html?tab=7', windowId: -1 }],
    });
    expect(await tabPanelOpen(7)).toBe(true);
    expect(await tabPanelOpen(8)).toBe(false);
  });
});

describe('whether a panel is in front', () => {
  function setup(tab: { active: boolean } | null) {
    let changed = () => {};
    const doc = {
      visibilityState: 'visible',
      addEventListener: (_type: string, listener: () => void) => (changed = listener),
    };
    vi.stubGlobal('document', doc);
    const now = { tab };
    vi.spyOn(fakeBrowser.tabs, 'get').mockImplementation((async () => {
      if (!now.tab) throw new Error('No tab');
      return now.tab;
    }) as never);
    const panel = new PanelInFront(7);
    const told = vi.fn();
    panel.subscribe(told);
    const change = async (visibility: string) => {
      doc.visibilityState = visibility;
      changed();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return { panel, told, change, now };
  }

  it('is not once the reader went to another tab, and is again when they come back', async () => {
    const { panel, told, change, now } = setup({ active: true });
    expect(panel.get()).toBe(true);
    now.tab = { active: false };
    await change('hidden');
    expect(panel.get()).toBe(false);
    now.tab = { active: true };
    await change('visible');
    expect(panel.get()).toBe(true);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('still is behind another window, where the reader only does something else for a moment', async () => {
    const { panel, told, change } = setup({ active: true });
    await change('hidden');
    expect(panel.get()).toBe(true);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('the local model for a panel in a tab the reader left', () => {
  // After the mocks above.
  const hook = async (settings = local) => {
    const { useSimplification } = await import('@/entrypoints/sidepanel/hooks/useSimplification');
    const panel = await renderHook(() => useSimplification(page, settings, '', true), undefined);
    await settle();
    return panel;
  };

  it('stops the paragraph on its way, and does it again when the reader is back', async () => {
    const panel = await hook();
    expect(asked.map(({ part }) => part)).toEqual(['0']);
    await setFront(false);
    expect(asked[0]!.aborted()).toBe(true);
    expect(asked).toHaveLength(1);
    expect(panel.current().states[0]).toEqual({ status: 'waiting' });
    // Nothing the reader did: the article is not shown as paused.
    expect(panel.current().paused).toBe(false);

    await setFront(true);
    expect(asked.map(({ part }) => part)).toEqual(['0', '0']);
    await act(async () => asked[1]!.answer());
    await settle();
    expect(panel.current().states[0]).toMatchObject({ status: 'done' });
    expect(asked.map(({ part }) => part)).toEqual(['0', '0', '1']);
    await panel.unmount();
  });

  it('finishes what the reader asked for', async () => {
    const panel = await hook();
    await act(async () => panel.current().startNow(3));
    await settle();
    const clicked = asked.find(({ part }) => part === '3')!;
    expect(clicked.priority).toBe('user');
    await setFront(false);
    expect(clicked.aborted()).toBe(false);
    await act(async () => clicked.answer());
    await settle();
    expect(panel.current().states[3]).toMatchObject({ status: 'done' });
    await panel.unmount();
  });

  it('stays paused when the reader paused it before leaving', async () => {
    const panel = await hook();
    await act(async () => panel.current().pause());
    await settle();
    await setFront(false);
    await setFront(true);
    expect(asked).toHaveLength(1);
    expect(panel.current().paused).toBe(true);
    await panel.unmount();
  });
});
