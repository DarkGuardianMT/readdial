// Runs a React hook in a small fake page, so tests can see what the panel does
// when its settings change. No test library: React's own `act` is enough.

import { parseHTML } from 'linkedom';
import { act, createElement } from 'react';
import { vi } from 'vitest';

export interface RenderedHook<Props, Result> {
  /** What the hook returned in the last render. */
  current: () => Result;
  rerender: (props: Props) => Promise<void>;
  unmount: () => Promise<void>;
}

export async function renderHook<Props, Result>(
  hook: (props: Props) => Result,
  props: Props,
): Promise<RenderedHook<Props, Result>> {
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // After the globals: react-dom looks at them when it is loaded.
  const { createRoot } = await import('react-dom/client');

  let result: Result;
  const Host = ({ value }: { value: Props }) => {
    result = hook(value);
    return null;
  };
  const root = createRoot(document.getElementById('root') as unknown as Element);
  const render = (value: Props) => act(async () => root.render(createElement(Host, { value })));
  await render(props);
  return {
    current: () => result,
    rerender: render,
    unmount: () => act(async () => root.unmount()),
  };
}
