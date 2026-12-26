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
  vi.stubGlobal('Event', (window as unknown as { Event: unknown }).Event);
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

describe('the page script after ReadDial was updated', () => {
  const runtime = fakeBrowser.runtime as unknown as Record<string, unknown>;
  const id = runtime.id;
  let card: ShadowRoot;
  let clickOn: (element: Element) => void;

  /** What Chrome does to scripts on open pages: no id any more, and every call fails. */
  function update() {
    const fail = () => {
      throw new Error('Extension context invalidated.');
    };
    runtime.id = undefined;
    runtime.connect = fail;
    runtime.onConnect = { addListener: fail, removeListener: fail };
    runtime.onMessage = { addListener: fail, removeListener: fail };
  }

  beforeEach(async () => {
    runtime.id = 'readdial';
    const listeners = new Map<string, (event: unknown) => void>();
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((type: string, listener: (event: unknown) => void, capture: boolean) => {
      listeners.set(type, listener);
      add(type as 'click', listener as EventListener, capture);
    }) as never);
    // Only the reader's own clicks count, and a test cannot make one: the listener is called directly.
    clickOn = (target) => listeners.get('click')?.({ isTrusted: true, button: 0, target, composedPath: () => [target] });
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((name: string) => {
      const element = create(name);
      element.getBoundingClientRect = () => ({ left: 0, bottom: 0, width: 500 }) as DOMRect;
      const attach = element.attachShadow?.bind(element);
      element.attachShadow = (init) => (card = attach(init));
      return element;
    }) as never);
    // The card makes no room for itself here: the fake page has no styles to change.
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('Element', (window as unknown as { Element: unknown }).Element);
    (window as unknown as Record<string, unknown>).getSelection = () => '';
    // Once more, with these in place.
    ((await import('@/entrypoints/page-cards')).default as unknown as { main: () => void }).main();
  });

  afterEach(() => {
    runtime.id = id;
    vi.restoreAllMocks();
  });

  /** The panel's help is on, with the page's one paragraph marked. */
  function start() {
    const panel = fakePort(PAGE_CARDS_PORT);
    connectToPage(panel);
    const paragraph = document.querySelector('p') as Element;
    paragraph.getBoundingClientRect = () => ({ left: 0, bottom: 0, width: 500 }) as DOMRect;
    panel.receive({ type: 'init', url: page, blocks: [{ index: 0, text: 'Een tekst.' }], language: 'nl' });
    return { panel, paragraph };
  }

  it('says what to do on the first click instead of waiting for ever, and then leaves the page alone', () => {
    const { panel, paragraph } = start();
    expect(paragraph.hasAttribute('data-readdial-block')).toBe(true);
    update();
    clickOn(paragraph);
    expect(card.querySelector('.body')?.textContent).toContain('ReadDial was updated');
    expect(card.querySelector('.retry')).toBeNull();
    expect(paragraph.hasAttribute('data-readdial-block')).toBe(false);
    expect(panel.posted).toEqual([{ type: 'ready', found: 1 }]);
    // The next click only closes the card.
    clickOn(paragraph);
    expect(document.documentElement.contains((card as unknown as { host: Element }).host)).toBe(false);
  });

  it('makes way for the new version’s script, which a page cannot make it do while it still works', () => {
    const { paragraph } = start();
    document.dispatchEvent(new Event('readdial-cards-replaced'));
    expect(paragraph.hasAttribute('data-readdial-block')).toBe(true);
    update();
    document.dispatchEvent(new Event('readdial-cards-replaced'));
    expect(paragraph.hasAttribute('data-readdial-block')).toBe(false);
  });
});
