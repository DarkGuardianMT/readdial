import { useEffect, useState } from 'react';
import type { Settings } from '@/lib/settings/schema';
import { loadApiKey, loadSettings, watchApiKey, watchSettings } from '@/lib/settings/storage';

export type SettingsState =
  | { status: 'loading' }
  | { status: 'ready'; settings: Settings; apiKey: string };

/** Loads settings once and keeps them in sync with storage. */
export function useSettings(): SettingsState {
  const [state, setState] = useState<SettingsState>({ status: 'loading' });

  useEffect(() => {
    let active = true;

    void Promise.all([loadSettings(), loadApiKey()]).then(([settings, apiKey]) => {
      if (active) setState({ status: 'ready', settings, apiKey });
    });

    const stopSettings = watchSettings((settings) =>
      setState((prev) => (prev.status === 'ready' ? { ...prev, settings } : prev)),
    );
    const stopApiKey = watchApiKey((apiKey) =>
      setState((prev) => (prev.status === 'ready' ? { ...prev, apiKey } : prev)),
    );

    return () => {
      active = false;
      stopSettings();
      stopApiKey();
    };
  }, []);

  return state;
}
