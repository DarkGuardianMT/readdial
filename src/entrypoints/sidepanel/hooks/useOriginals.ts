import { useState } from 'react';
import type { Article } from '@/lib/extract/types';

/**
 * Paragraphs whose original text the reader opened or closed by hand,
 * different from what "Show all originals" says.
 */
export type OriginalOverrides = ReadonlyMap<number, boolean>;

const NO_OVERRIDES: OriginalOverrides = new Map();

export function isOriginalShown(overrides: OriginalOverrides, showAll: boolean, index: number): boolean {
  return overrides.get(index) ?? showAll;
}

/** Flips one paragraph. An override that matches "Show all originals" is dropped. */
export function toggleOriginal(overrides: OriginalOverrides, showAll: boolean, index: number): OriginalOverrides {
  const shown = !isOriginalShown(overrides, showAll, index);
  const next = new Map(overrides);
  if (shown === showAll) next.delete(index);
  else next.set(index, shown);
  return next;
}

export interface Originals {
  showAll: boolean;
  setShowAll: (showAll: boolean) => void;
  isShown: (index: number) => boolean;
  toggle: (index: number) => void;
}

/**
 * Which originals are open. "Show all originals" stays on for the next page;
 * paragraphs opened or closed by hand only count for the page they belong to.
 */
export function useOriginals(article: Article | null): Originals {
  const [showAll, setShowAllState] = useState(false);
  const [saved, setSaved] = useState<{ article: Article | null; overrides: OriginalOverrides }>({
    article,
    overrides: NO_OVERRIDES,
  });
  const overrides = saved.article === article ? saved.overrides : NO_OVERRIDES;

  return {
    showAll,
    setShowAll: (value) => {
      setShowAllState(value);
      setSaved({ article, overrides: NO_OVERRIDES });
    },
    isShown: (index) => isOriginalShown(overrides, showAll, index),
    toggle: (index) => setSaved({ article, overrides: toggleOriginal(overrides, showAll, index) }),
  };
}
