// The monthly spend counter in chrome.storage.local (never synced).

import { storage } from 'wxt/utils/storage';
import { currentRecord, type SpendRecord, type SpendStore } from './guard';

const spendItem = storage.defineItem<SpendRecord | null>('local:spend', { version: 1 });

export const browserSpendStore: SpendStore = {
  load: () => spendItem.getValue(),
  save: (record) => spendItem.setValue(record),
};

/** This month's numbers (zero if nothing was spent yet this month). */
export async function loadCurrentSpend(now = new Date()): Promise<SpendRecord> {
  return currentRecord(await spendItem.getValue(), now);
}

export function watchSpend(callback: (record: SpendRecord) => void): () => void {
  return spendItem.watch((value) => callback(currentRecord(value, new Date())));
}
