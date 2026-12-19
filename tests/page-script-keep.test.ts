// The script on the page (src/entrypoints/page-cards.ts) when the side panel's
// connection ends: a deliberate stop sends 'off' first, a closing panel cannot,
// and then the page asks the background script to keep the help on.

import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PAGE_CARDS_BACKGROUND_PORT, PAGE_CARDS_PORT } from '@/lib/page-cards/protocol';

const page = 'https://www.nos.nl/artikel/1';

type Listener = (message: unknown) => void;

function fakePort(name: string) {
  const onMessage: Listener[] = [];
  const onDisconnect: (() => void)[] = [];
  return {
    name,
    posted: [] as unknown[],
    postMessage(message: unknown) {
      this.posted.push(message);
    },
    disconnect: vi.fn(),
    onMessage: { addListener: (listener: Listener) => onMessage.push(listener) },
    onDisconnect: { addListener: (listener: () => void) => onDisconnect.push(listener) },
    /** A message from the other end. */
    receive: (message: unknown) => onMessage.forEach((listener) => listener(message)),
    /** The other end went away. */
    end: () => onDisconnect.forEach((listener) => listener()),
  };
}

let connectToPage: (port: unknown) => void;
let background: ReturnType<typeof fakePort>;
let connect: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  fakeBrowser.reset();
  const { window, document } = parseHTML('<html><head></head><body><p>Een tekst.</p></body></html>');
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('location', { href: page });
  vi.stubGlobal('getComputedStyle', () => ({ backgroundColor: 'rgb(255, 255, 255)', cursor: 'auto' }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  background = fakePort(PAGE_CARDS_BACKGROUND_PORT);
  connect = vi.fn(() => background);
  const runtime = fakeBrowser.runtime as unknown as Record<string, unknown>;
  runtime.onConnect = { addListener: (listener: typeof connectToPage) => (connectToPage = listener), removeListener: () => {} };
  runtime.connect = connect;
  runtime.onMessage = { addListener: () => {}, removeListener: () => {} };
  const script = (await import('@/entrypoints/page-cards')).default as unknown as { main: () => void };
  script.main();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The side panel connects and turns its help on for this page. */
function panelOn(url = page) {
  const panel = fakePort(PAGE_CARDS_PORT);
  connectToPage(panel);
  panel.receive({ type: 'init', url, blocks: [], language: 'en' });
  return panel;
}

describe('the page script when the side panel goes away', () => {
  it('asks the background script to keep the help on, in the page’s language, when the panel closed', () => {
    const panel = panelOn();
    expect(panel.posted).toEqual([{ type: 'ready', found: 0 }]);
    panel.end();
    expect(connect).toHaveBeenCalledWith({ name: PAGE_CARDS_BACKGROUND_PORT });
    expect(background.posted).toEqual([{ type: 'keep', language: 'en' }]);
  });

  it('keeps nothing after a deliberate stop', () => {
    const panel = panelOn();
    panel.receive({ type: 'off' });
    panel.end();
    expect(connect).not.toHaveBeenCalled();
  });

  it('keeps nothing when the panel had read another page', () => {
    const panel = panelOn('https://www.nos.nl/artikel/2');
    expect(panel.posted).toEqual([{ type: 'stale' }]);
    panel.end();
    expect(connect).not.toHaveBeenCalled();
  });

  it('keeps nothing for an old connection the panel replaced', () => {
    const first = panelOn();
    const second = panelOn();
    first.end();
    expect(connect).not.toHaveBeenCalled();
    second.end();
    expect(background.posted).toEqual([{ type: 'keep', language: 'en' }]);
  });
});
