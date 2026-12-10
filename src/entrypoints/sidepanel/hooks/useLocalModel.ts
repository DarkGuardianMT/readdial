import { useEffect, useState, useSyncExternalStore } from 'react';
import type { EngineStatus } from '@/lib/local/engine';
import { localEngine } from '@/lib/local/local-engine';
import { checkLocalSupport, type LocalSupport } from '@/lib/local/support';

/** What the local model is doing right now. */
export function useEngineStatus(): EngineStatus {
  return useSyncExternalStore(localEngine.subscribe, localEngine.getStatus);
}

/** Whether this computer can run a local model; null while checking. */
export function useLocalSupport(): LocalSupport | null {
  const [support, setSupport] = useState<LocalSupport | null>(null);
  useEffect(() => {
    let active = true;
    void checkLocalSupport().then((result) => active && setSupport(result));
    return () => {
      active = false;
    };
  }, []);
  return support;
}
