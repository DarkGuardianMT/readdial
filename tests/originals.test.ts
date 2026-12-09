import { describe, expect, it } from 'vitest';
import { isOriginalShown, toggleOriginal, type OriginalOverrides } from '@/entrypoints/sidepanel/hooks/useOriginals';

const none: OriginalOverrides = new Map();

describe('isOriginalShown', () => {
  it('follows "Show all originals" when the paragraph was not toggled', () => {
    expect(isOriginalShown(none, false, 3)).toBe(false);
    expect(isOriginalShown(none, true, 3)).toBe(true);
  });

  it('prefers a toggle by hand', () => {
    expect(isOriginalShown(new Map([[3, true]]), false, 3)).toBe(true);
    expect(isOriginalShown(new Map([[3, false]]), true, 3)).toBe(false);
  });
});

describe('toggleOriginal', () => {
  it('opens one paragraph without touching the others', () => {
    const next = toggleOriginal(none, false, 2);
    expect(isOriginalShown(next, false, 2)).toBe(true);
    expect(isOriginalShown(next, false, 1)).toBe(false);
  });

  it('closes one paragraph while all originals are shown', () => {
    const next = toggleOriginal(none, true, 2);
    expect(isOriginalShown(next, true, 2)).toBe(false);
    expect(isOriginalShown(next, true, 1)).toBe(true);
  });

  it('drops the override when toggled back', () => {
    const next = toggleOriginal(toggleOriginal(none, false, 2), false, 2);
    expect(next.size).toBe(0);
  });

  it('does not change the map it was given', () => {
    toggleOriginal(none, false, 2);
    expect(none.size).toBe(0);
  });
});
