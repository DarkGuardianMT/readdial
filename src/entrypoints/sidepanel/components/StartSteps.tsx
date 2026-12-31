import { toolbarOpensWindow, type Settings } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';

/**
 * The panel without an article, first seen right after setup: the same way to
 * start as the welcome tab and the last setup step tell. The toolbar button
 * opens the small window or, when chosen in Settings, reads in this panel.
 */
export function StartSteps({ settings, setupComplete }: { settings: Settings; setupComplete: boolean }) {
  const t = useUiText();
  const opensWindow = toolbarOpensWindow(settings, setupComplete);
  // Without a model (one that is still to be downloaded, say) the reader gets the original.
  const inPanel = !setupComplete
    ? t.reader.startPanelOriginal
    : `${t.reader.startPanel}${settings.pageHelp ? ` ${t.reader.startPanelCards}` : ''}`;
  const site = settings.readingLanguages.includes('nl') ? 'nos.nl' : 'bbc.com';
  return (
    <section className="start" aria-labelledby="start-title">
      <h2 id="start-title">{t.reader.startTitle}</h2>
      <ol className="start-steps">
        <li>{t.reader.startOpen(site)}</li>
        <li>
          {opensWindow ? (
            <>
              {t.reader.startPressWindow}
              <strong>{t.launcher.read}</strong>
              {t.reader.startPressWindowEnd}
            </>
          ) : (
            t.reader.startPress
          )}
        </li>
        <li>{opensWindow ? t.reader.startClick : inPanel}</li>
      </ol>
      {opensWindow && <p className="hint">{t.reader.startWholeArticle}</p>}
    </section>
  );
}
