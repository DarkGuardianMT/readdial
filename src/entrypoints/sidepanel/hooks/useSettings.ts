import { useEffect, useState } from 'react';
import type { LocalModelId } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import {
  loadApiKey,
  loadLocalModels,
  loadSettings,
  watchApiKey,
  watchLocalModels,
  watchSettings,
} from '@/lib/settings/storage';

export type SettingsState =
  | { status: 'loading' }
  | { status: 'ready'; settings: Settings; apiKey: string; localModels: LocalModelId[] };

/** Loads settings once and keeps them in sync with storage. */
export function useSettings(): SettingsState {
  const [state, setState] = useState<SettingsState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    // A change that arrives while the first load is on its way is newer than
    // what that load may return: it is kept here and wins.
    const early: Partial<Omit<Extract<SettingsState, { status: 'ready' }>, 'status'>> = {};
    const apply = (change: typeof early) =>
      setState((prev) => {
        if (prev.status === 'ready') return { ...prev, ...change };
        Object.assign(early, change);
        return prev;
      });

    const stopSettings = watchSettings((settings) => apply({ settings }));
    const stopApiKey = watchApiKey((apiKey) => apply({ apiKey }));
    const stopLocalModels = watchLocalModels((localModels) => apply({ localModels }));

    void Promise.all([loadSettings(), loadApiKey(), loadLocalModels()]).then(([settings, apiKey, localModels]) => {
      if (active) setState({ status: 'ready', settings, apiKey, localModels, ...early });
    });

    return () => {
      active = false;
      stopSettings();
      stopApiKey();
      stopLocalModels();
    };
  }, []);

  return state;
}
