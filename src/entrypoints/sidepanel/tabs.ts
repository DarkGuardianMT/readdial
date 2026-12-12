// The panel's two views and how the keyboard moves between them (the WAI-ARIA
// tabs pattern: one Tab stop, then the arrow keys). Pure, unit-tested.

export type Tab = 'reader' | 'settings';

export const TABS: { id: Tab; label: string }[] = [
  { id: 'reader', label: 'Reader' },
  { id: 'settings', label: 'Settings' },
];

const KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index + count - 1) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
};

/** The tab an arrow key, Home or End moves to, or null for other keys. */
export function nextTab(current: Tab, key: string): Tab | null {
  const move = KEYS[key];
  if (!move) return null;
  const index = TABS.findIndex(({ id }) => id === current);
  return TABS[move(index, TABS.length)]?.id ?? null;
}
