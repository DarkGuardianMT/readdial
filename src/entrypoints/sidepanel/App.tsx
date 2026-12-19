import { useCallback, useEffect, useState } from 'react';
import { localEngine } from '@/lib/local/local-engine';
import { isSetupComplete, TEXT_SCALE, type Level, type PageLanguage } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { LanguagePicker } from './components/LanguagePicker';
import { LevelPicker } from './components/LevelPicker';
import { useEngineStatus } from './hooks/useLocalModel';
import { useSettings, type SettingsState } from './hooks/useSettings';
import { BackIcon, NotebookIcon, SettingsIcon } from './icons';
import { UiTextProvider, useUiText } from './ui-text';
import { NotebookView } from './views/NotebookView';
import { ReaderView, type PageLanguageControl } from './views/ReaderView';
import { SettingsView } from './views/SettingsView';


export function App() {
  const state = useSettings();
  // ReadDial's own words follow "Explain words in"; English until the settings are read.
  const language = state.status === 'ready' ? state.settings.helpLanguage : 'en';
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const scale = TEXT_SCALE[state.status === 'ready' ? state.settings.textSize : 'normal'];
  useEffect(() => {
    document.documentElement.style.setProperty('--text-scale', String(scale));
  }, [scale]);
  return (
    <UiTextProvider language={language}>
      <Panel state={state} />
    </UiTextProvider>
  );
}

/** What the panel shows: the article, or one of the two views behind the icons on the right. */
type View = 'reader' | 'notebook' | 'settings';

const VIEWS = [
  { id: 'notebook', Icon: NotebookIcon },
  { id: 'settings', Icon: SettingsIcon },
] as const;

function Panel({ state }: { state: SettingsState }) {
  const [view, setView] = useState<View>('reader');
  const t = useUiText();
  const engineKind = useEngineStatus().kind;
  const provider = state.status === 'ready' ? state.settings.provider : null;
  // The article's language; without an article, the language whose level the top row shows.
  const [page, setPage] = useState<PageLanguageControl | null>(null);
  const [noArticleLanguage, setNoArticleLanguage] = useState<PageLanguage | null>(null);
  const onPageLanguage = useCallback((next: PageLanguageControl | null) => setPage(next), []);
  const headerLanguage: PageLanguage | null =
    state.status !== 'ready'
      ? null
      : (page?.language ?? noArticleLanguage ?? state.settings.readingLanguages[0] ?? 'nl');
  const setLevel = (language: PageLanguage, level: Level) =>
    void updateSettings((current) => ({ levels: { ...current.levels, [language]: level } }));

  // With a cloud model in use, a local model need not stay in graphics memory.
  // A download that is still running goes on.
  useEffect(() => {
    if (provider === 'openrouter' && engineKind === 'ready') localEngine.stop();
  }, [provider, engineKind]);

  return (
    <div className="app">
      <header className="app-header">
        {/* No title: Chrome shows the extension's name above the panel already. */}
        {/* Reading: the level on the left. Elsewhere the level does nothing, so the way back is there instead. */}
        {view !== 'reader' ? (
          <button type="button" className="back-button" onClick={() => setView('reader')}>
            <BackIcon />
            {t.app.reader}
          </button>
        ) : state.status === 'ready' && headerLanguage !== null ? (
          // The language of the page and the reader's level in it: each language has its own level.
          <div className="reading-picker">
            <LanguagePicker language={headerLanguage} onChange={page ? page.choose : setNoArticleLanguage} />
            <LevelPicker
              level={state.settings.levels[headerLanguage]}
              label={t.app.levelIn(t.languages[headerLanguage])}
              onChange={(level) => setLevel(headerLanguage, level)}
            />
          </div>
        ) : (
          <span />
        )}
        <nav className="header-tools" aria-label={t.app.views}>
          {VIEWS.map(({ id, Icon }) => (
            <button
              key={id}
              type="button"
              className="icon-button"
              aria-pressed={view === id}
              aria-controls={`panel-${id}`}
              aria-label={t.app[id]}
              title={t.app[id]}
              // A second click goes back to reading.
              onClick={() => setView(view === id ? 'reader' : id)}
            >
              <Icon />
            </button>
          ))}
        </nav>
      </header>

      {state.status === 'loading' ? (
        <main className="app-main">
          <p className="placeholder">{t.app.loading}</p>
        </main>
      ) : (
        // Both views stay mounted and the inactive one is hidden, so switching
        // to Settings does not throw away the article being read.
        <>
          <main
            id="panel-reader"
            className="app-main"
            hidden={view !== 'reader'}
          >
            <ReaderView
              settings={state.settings}
              apiKey={state.apiKey}
              localModels={state.localModels}
              setupComplete={isSetupComplete(state.settings, state.apiKey, state.localModels)}
              onOpenSettings={() => setView('settings')}
              onPageLanguage={onPageLanguage}
            />
          </main>
          <main
            id="panel-notebook"
            className="app-main"
            hidden={view !== 'notebook'}
          >
            {/* Mounted only while shown: nothing to keep, and no storage watch in the background. */}
            {view === 'notebook' && <NotebookView />}
          </main>
          <main
            id="panel-settings"
            className="app-main"
            hidden={view !== 'settings'}
          >
            <SettingsView settings={state.settings} apiKey={state.apiKey} localModels={state.localModels} />
          </main>
        </>
      )}
    </div>
  );
}
