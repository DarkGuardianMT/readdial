// Where the word notebook is kept: chrome.storage.local only, like everything
// else (never storage.sync, never a server). The side panel, the page card
// without the panel (service worker) and other windows all write to it, so
// every change is a read–change–write under one Web Lock (see atomic.ts).

import { storage } from 'wxt/utils/storage';
import { atomically } from '../settings/atomic';
import { addLookup, readEntries, removeEntry, type Lookup, type NotebookEntry } from './entries';

export type { Lookup, NotebookEntry, NotebookExample, NotebookSort } from './entries';

const notebookItem = storage.defineItem<NotebookEntry[]>('local:notebook', { fallback: [] });
const LOCK = 'notebook';

export async function loadNotebook(): Promise<NotebookEntry[]> {
  return readEntries(await notebookItem.getValue());
}

async function change(update: (entries: NotebookEntry[]) => NotebookEntry[]): Promise<void> {
  await atomically(LOCK, async () => {
    const before = readEntries(await notebookItem.getValue());
    const after = update(before);
    if (after !== before) await notebookItem.setValue(after);
  });
}

/** Puts a phrase the reader opened in the notebook. Never throws: the notebook must not get in the way of reading. */
export async function saveLookup(lookup: Lookup): Promise<void> {
  try {
    await change((entries) => addLookup(entries, lookup, Date.now()));
  } catch (error) {
    console.warn('ReadDial: the notebook could not be saved', error);
  }
}

export function deleteNotebookEntry(id: string): Promise<void> {
  return change((entries) => removeEntry(entries, id));
}

/** Settings → Privacy → Delete notebook. */
export function clearNotebook(): Promise<void> {
  return atomically(LOCK, () => notebookItem.removeValue());
}

/** Calls `onChange` whenever any window changes the notebook. Returns the function that stops it. */
export function watchNotebook(onChange: (entries: NotebookEntry[]) => void): () => void {
  return notebookItem.watch((value) => onChange(readEntries(value)));
}
