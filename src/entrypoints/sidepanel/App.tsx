import { useCallback, useEffect, useState } from 'react';
import { panelModel } from '@/lib/local/panel-model';
import {
  isSetupComplete,
  TEXT_SCALE,
  THEMES,
  usesBuiltInModel,
  type Level,
  type PageLanguage,
  type Theme,
} from '@/lib/settings/schema';
import { credentialOf } from '@/lib/settings/credential';
import { updateSettings } from '@/lib/settings/storage';
import { LanguagePicker } from './components/LanguagePicker';
import { LevelPicker } from './components/LevelPicker';
import { useEngineStatus } from './hooks/useLocalModel';
import { useSettings, type SettingsState } from './hooks/useSettings';
import { useTheme } from './hooks/useTheme';
import { BackIcon, NotebookIcon, SettingsIcon, ThemeAutoIcon, ThemeDarkIcon, ThemeLightIcon } from './icons';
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
  useTheme(state.status === 'ready' ? state.settings.theme : 'auto');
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

const THEME_ICONS: Record<Theme, typeof ThemeAutoIcon> = {
  auto: ThemeAutoIcon,
  light: ThemeLightIcon,
  dark: ThemeDarkIcon,
};

/** Goes through the colours: automatic, light, dark. They count for the panel, the small window and the cards on the page. */
function ThemeButton({ theme }: { theme: Theme }) {
  const t = useUiText();
  const Icon = THEME_ICONS[theme];
  const label = t.app.theme(t.app.themes[theme]);
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] as Theme;
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} onClick={() => void updateSettings({ theme: next })}>
      <Icon />
    </button>
  );
}

function Panel({ state }: { state: SettingsState }) {
  const [view, setView] = useState<View>('reader');
  const t = useUiText();
  const credential = state.status === 'ready' ? credentialOf(state.settings, state.apiKey, state.chatGpt.id) : '';
  const engineKind = useEngineStatus().kind;
  const otherModel = state.status === 'ready' && !usesBuiltInModel(state.settings);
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

  // With another model in use, the built-in one need not stay in graphics memory.
  // A download that is still running goes on.
  useEffect(() => {
    if (otherModel && engineKind === 'ready') panelModel.stop();
  }, [otherModel, engineKind]);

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
          {state.status === 'ready' && <ThemeButton theme={state.settings.theme} />}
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
              credential={credential}
              cloudReady={state.apiKey !== '' || state.chatGpt.id !== ''}
              chatGpt={state.chatGpt}
              localModels={state.localModels}
              setupComplete={isSetupComplete(state.settings, credential, state.localModels)}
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
            <SettingsView
              settings={state.settings}
              apiKey={state.apiKey}
              chatGpt={state.chatGpt}
              localModels={state.localModels}
            />
          </main>
        </>
      )}
    </div>
  );
}
