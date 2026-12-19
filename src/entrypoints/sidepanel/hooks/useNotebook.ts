import { useEffect, useState } from 'react';
import { loadNotebook, watchNotebook, type NotebookEntry } from '@/lib/notebook/store';

/** The word notebook, kept up to date when any window or the page card adds to it. Null while it loads. */
export function useNotebook(): NotebookEntry[] | null {
  const [entries, setEntries] = useState<NotebookEntry[] | null>(null);
  useEffect(() => {
    let active = true;
    void loadNotebook().then(
      (value) => active && setEntries(value),
      () => active && setEntries([]),
    );
    const unwatch = watchNotebook((value) => active && setEntries(value));
    return () => {
      active = false;
      unwatch();
    };
  }, []);
  return entries;
}
