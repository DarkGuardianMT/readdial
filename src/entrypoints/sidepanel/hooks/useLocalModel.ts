import { useEffect, useState, useSyncExternalStore } from 'react';
import type { EngineStatus } from '@/lib/local/engine';
import { adviseSetup, readDeviceSignals, type DeviceSignals, type SetupAdvice } from '@/lib/local/device';
import { localEngine, localSpeed } from '@/lib/local/local-engine';
import type { SpeedSample } from '@/lib/local/speed';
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

/** What this computer is likely to run, guessed from what the browser tells; null while checking. */
export function useSetupAdvice(): { signals: DeviceSignals; advice: SetupAdvice } | null {
  const [result, setResult] = useState<{ signals: DeviceSignals; advice: SetupAdvice } | null>(null);
  useEffect(() => {
    let active = true;
    void readDeviceSignals().then((signals) => active && setResult({ signals, advice: adviseSetup(signals) }));
    return () => {
      active = false;
    };
  }, []);
  return result;
}

/** How fast the local model answered in this panel. */
export function useSpeedSamples(): SpeedSample[] {
  return useSyncExternalStore(localSpeed.subscribe, localSpeed.getSamples);
}
