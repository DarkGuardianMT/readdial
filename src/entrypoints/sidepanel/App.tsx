import { useState } from 'react';
import { ReaderView } from './views/ReaderView';
import { SettingsView } from './views/SettingsView';

type Tab = 'reader' | 'settings';

const TABS: { id: Tab; label: string }[] = [
  { id: 'reader', label: 'Reader' },
  { id: 'settings', label: 'Settings' },
];

export function App() {
  const [tab, setTab] = useState<Tab>('reader');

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
        {tab === 'reader' ? <ReaderView /> : <SettingsView />}
      </main>
    </div>
  );
}
