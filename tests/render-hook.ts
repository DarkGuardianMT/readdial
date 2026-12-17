// Runs a React hook or component in a small fake page, so tests can see what
// the panel does when its state changes. No test library: React's own `act`
// is enough.

import { parseHTML } from 'linkedom';
import { act, createElement, type ReactElement } from 'react';
import { vi } from 'vitest';

export interface RenderedHook<Props, Result> {
  /** What the hook returned in the last render. */
  current: () => Result;
  rerender: (props: Props) => Promise<void>;
  unmount: () => Promise<void>;
}

export interface Rendered {
  container: Element;
  rerender: (element: ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
}

/** Renders an element into a fresh fake page. */
export async function render(element: ReactElement): Promise<Rendered> {
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // After the globals: react-dom looks at them when it is loaded.
  const { createRoot } = await import('react-dom/client');
  const container = document.getElementById('root') as unknown as Element;
  const root = createRoot(container);
  const rerender = (next: ReactElement) => act(async () => root.render(next));
  await rerender(element);
  return { container, rerender, unmount: () => act(async () => root.unmount()) };
}

export async function renderHook<Props, Result>(
  hook: (props: Props) => Result,
  props: Props,
): Promise<RenderedHook<Props, Result>> {
  let result: Result;
  const Host = ({ value }: { value: Props }) => {
    result = hook(value);
    return null;
  };
  const rendered = await render(createElement(Host, { value: props }));
  return {
    current: () => result,
    rerender: (value) => rendered.rerender(createElement(Host, { value })),
    unmount: rendered.unmount,
  };
}

/** A click that bubbles up to React's listener, as a real one does. */
export function click(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error('Nothing to click');
  const view = element.ownerDocument.defaultView as unknown as { Event: typeof Event };
  return act(async () => {
    element.dispatchEvent(new view.Event('click', { bubbles: true }));
  });
}
