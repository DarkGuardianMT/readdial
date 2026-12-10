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

    void Promise.all([loadSettings(), loadApiKey(), loadLocalModels()]).then(([settings, apiKey, localModels]) => {
      if (active) setState({ status: 'ready', settings, apiKey, localModels });
    });

    const stopSettings = watchSettings((settings) =>
      setState((prev) => (prev.status === 'ready' ? { ...prev, settings } : prev)),
    );
    const stopApiKey = watchApiKey((apiKey) =>
      setState((prev) => (prev.status === 'ready' ? { ...prev, apiKey } : prev)),
    );
    const stopLocalModels = watchLocalModels((localModels) =>
      setState((prev) => (prev.status === 'ready' ? { ...prev, localModels } : prev)),
    );

    return () => {
      active = false;
      stopSettings();
      stopApiKey();
      stopLocalModels();
    };
  }, []);

  return state;
}
