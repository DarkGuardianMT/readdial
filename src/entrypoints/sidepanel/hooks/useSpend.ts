import { useEffect, useState } from 'react';
import type { SpendRecord } from '@/lib/budget/guard';
import { loadCurrentSpend, watchSpend } from '@/lib/budget/spend-storage';

/** This month's spending, kept up to date while the panel is open. */
export function useSpend(): SpendRecord | null {
  const [record, setRecord] = useState<SpendRecord | null>(null);

  useEffect(() => {
    let active = true;
    void loadCurrentSpend().then((value) => {
      if (active) setRecord(value);
    });
    const stop = watchSpend(setRecord);
    return () => {
      active = false;
      stop();
    };
  }, []);

  return record;
}
