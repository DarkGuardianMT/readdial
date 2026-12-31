import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { LocalModelDownload } from '@/entrypoints/sidepanel/components/LocalModelDownload';
import { StartSteps } from '@/entrypoints/sidepanel/components/StartSteps';
import { UiTextProvider } from '@/entrypoints/sidepanel/ui-text';
import { LOCAL_MODELS } from '@/lib/local/models';
import { ProviderError, type ProviderErrorKind } from '@/lib/providers/types';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { render } from './render-hook';

const engine = vi.hoisted(() => ({ status: { kind: 'idle' } as Record<string, unknown> }));
vi.mock('@/entrypoints/sidepanel/hooks/useLocalModel', async (original) => ({
  ...(await original<object>()),
  useEngineStatus: () => engine.status,
}));

beforeEach(() => fakeBrowser.reset());
afterEach(() => vi.unstubAllGlobals());

async function steps(patch: Partial<Settings>, setupComplete = true, language: 'en' | 'tr' = 'en') {
  const settings = { ...DEFAULT_SETTINGS, readerTipSeen: true, ...patch };
  const page = await render(createElement(UiTextProvider, { language, children: createElement(StartSteps, { settings, setupComplete }) }));
  return { items: [...page.container.querySelectorAll('li')].map((item) => item.textContent), text: page.container.textContent };
}

describe('the panel without an article', () => {
  it('tells the way through the small window', async () => {
    const { items, text } = await steps({});
    expect(items[0]).toContain('nos.nl');
    expect(items[1]).toBe('Click the ReadDial button in the toolbar, then Simplify this page.');
    expect(items[2]).toContain('Click a paragraph on the page');
    expect(text).toContain('Open side panel');
    expect((await steps({}, true, 'tr')).items[1]).toBe('Araç çubuğundaki ReadDial düğmesine, sonra Bu sayfayı sadeleştir’e bas.');
  });

  it('tells the way through the panel when the button opens that', async () => {
    const { items, text } = await steps({ toolbarOpens: 'panel' });
    expect(items[1]).toBe('Click the ReadDial button in the toolbar.');
    expect(items[2]).toBe('The article appears here in simpler words. You can also click a paragraph on the page.');
    expect(text).not.toContain('Open side panel');
    expect((await steps({ toolbarOpens: 'panel', pageHelp: false })).items[2]).toBe('The article appears here in simpler words.');
  });

  it('promises no simpler text while there is no model', async () => {
    expect((await steps({}, false)).items[2]).toBe('The article appears here, without menus or ads.');
  });

  it('names an English site to who reads only English', async () => {
    expect((await steps({ readingLanguages: ['en'] })).items[0]).toContain('bbc.com');
  });
});

describe('a download that failed', () => {
  const failed = async (kind: ProviderErrorKind, message: string) => {
    const model = LOCAL_MODELS[0].id;
    engine.status = { kind: 'error', model, error: new ProviderError(kind, message) };
    const page = await render(createElement(UiTextProvider, { language: 'en', children: createElement(LocalModelDownload, { model, downloaded: false }) }));
    return page.container.querySelector('[role="alert"]')?.textContent;
  };

  it('says to check the connection, without a word about a provider', async () => {
    expect(await failed('network', 'The download was interrupted.')).toBe(
      'The model could not be downloaded. Check your internet connection and try again. Parts that are already here are kept.',
    );
  });

  it('keeps the other reasons', async () => {
    expect(await failed('storage', '')).toContain('not enough free disk space');
  });
});
