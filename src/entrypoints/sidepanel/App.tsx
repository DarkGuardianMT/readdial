import { useEffect, useState } from 'react';
import { localEngine } from '@/lib/local/local-engine';
import { isSetupComplete } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { LevelPicker } from './components/LevelPicker';
import { useEngineStatus } from './hooks/useLocalModel';
import { useSettings } from './hooks/useSettings';
import { nextTab, TABS, type Tab } from './tabs';
import { ReaderView } from './views/ReaderView';
import { SettingsView } from './views/SettingsView';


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
        {/* No title: Chrome shows the extension's name above the panel already. */}
        {/* One Tab stop for the tab list; the arrow keys, Home and End move between the tabs. */}
        <nav
          className="tabs"
          role="tablist"
          aria-label="Views"
          onKeyDown={(event) => {
            const next = nextTab(tab, event.key);
            if (!next) return;
            event.preventDefault();
            setTab(next);
            document.getElementById(`tab-${next}`)?.focus();
          }}
        >
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              className="tab"
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        {state.status === 'ready' && (
          <LevelPicker level={state.settings.level} onChange={(level) => void updateSettings({ level })} />
        )}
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
