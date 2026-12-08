import { useEffect, useRef, useState } from 'react';
import { isSetupComplete } from '@/lib/settings/schema';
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
  const checkedFirstRun = useRef(false);

  // First run: if there is no API key or model yet, start on Settings.
  // Only checked once, so the user can still switch tabs freely afterwards.
  useEffect(() => {
    if (state.status !== 'ready' || checkedFirstRun.current) return;
    checkedFirstRun.current = true;
    if (!isSetupComplete(state.settings, state.apiKey)) setTab('settings');
  }, [state]);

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

      <main id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="app-main">
        {state.status === 'loading' ? (
          <p className="placeholder">Loading…</p>
        ) : tab === 'reader' ? (
          <ReaderView
            setupComplete={isSetupComplete(state.settings, state.apiKey)}
            onOpenSettings={() => setTab('settings')}
          />
        ) : (
          <SettingsView settings={state.settings} apiKey={state.apiKey} />
        )}
      </main>
    </div>
  );
}
