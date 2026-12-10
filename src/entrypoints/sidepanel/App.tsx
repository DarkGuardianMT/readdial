import { useEffect, useState } from 'react';
import { localEngine } from '@/lib/local/local-engine';
import { isSetupComplete } from '@/lib/settings/schema';
import { useEngineStatus } from './hooks/useLocalModel';
import { useSettings } from './hooks/useSettings';
import { ReaderView } from './views/ReaderView';
import { SettingsView } from './views/SettingsView';

type Tab = 'reader' | 'settings';

const TABS: { id: Tab; label: string }[] = [
  { id: 'reader', label: 'Reader' },
  { id: 'settings', label: 'Settings' },
];

export function App() {
  const [tab, setTab] = useState<Tab>('reader');
  const state = useSettings();
  const engineKind = useEngineStatus().kind;
  const provider = state.status === 'ready' ? state.settings.provider : null;

  // With a cloud model in use, a local model need not stay in graphics memory.
  // A download that is still running goes on.
  useEffect(() => {
    if (provider === 'openrouter' && engineKind === 'ready') localEngine.stop();
  }, [provider, engineKind]);

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-title">ReadDial</h1>
        <nav className="tabs" role="tablist" aria-label="Views">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              className="tab"
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {state.status === 'loading' ? (
        <main className="app-main">
          <p className="placeholder">Loading…</p>
        </main>
      ) : (
        // Both views stay mounted and the inactive one is hidden, so switching
        // to Settings does not throw away the article being read.
        <>
          <main
            id="panel-reader"
            role="tabpanel"
            aria-labelledby="tab-reader"
            className="app-main"
            hidden={tab !== 'reader'}
          >
            <ReaderView
              settings={state.settings}
              apiKey={state.apiKey}
              localModels={state.localModels}
              setupComplete={isSetupComplete(state.settings, state.apiKey, state.localModels)}
              onOpenSettings={() => setTab('settings')}
            />
          </main>
          <main
            id="panel-settings"
            role="tabpanel"
            aria-labelledby="tab-settings"
            className="app-main"
            hidden={tab !== 'settings'}
          >
            <SettingsView settings={state.settings} apiKey={state.apiKey} localModels={state.localModels} />
          </main>
        </>
      )}
    </div>
  );
}
