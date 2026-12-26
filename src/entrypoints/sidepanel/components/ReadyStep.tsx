import { useEffect, useState } from 'react';
import { getLocalModel } from '@/lib/local/models';
import { runsOnDevice, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { useUiText } from '../ui-text';
import { CreditsLink } from './CreditsLink';
import { KeyLimit, testConnection, type TestResult } from './TestConnection';

interface ReadyStepProps {
  settings: Settings;
  apiKey: string;
  /**
   * The reader went through setup in this panel: the step has its number, and
   * a new cloud connection is tested once. A reader who set up before this
   * step existed sees it once without either.
   */
  afterSetup: boolean;
  step: { n: number; total: number };
}

/**
 * The last step of setup: the model is ready, and the two things to do while
 * reading, click a paragraph and click a word. Shown until "Start reading".
 */
export function ReadyStep({ settings, apiKey, afterSetup, step }: ReadyStepProps) {
  const t = useUiText();
  const cloud = !runsOnDevice(settings);

  return (
    <section className="setup" aria-labelledby="ready-title">
      {afterSetup && <p className="setup-step">{t.setup.step(step.n, step.total)}</p>}
      <h2 id="ready-title">{afterSetup ? t.ready.title : t.ready.titleLater}</h2>

      {!cloud && (
        <div className="notice" role="status">
          <p>{t.ready.local(getLocalModel(settings.localModel).label)}</p>
        </div>
      )}
      {cloud && afterSetup && <CloudCheck settings={settings} apiKey={apiKey} />}

      <div className="gesture">
        <div className="gesture-picture" aria-hidden="true">
          <span className="gesture-line" />
          <span className="gesture-line short" />
          <span className="gesture-card">
            <span className="gesture-line" />
            <span className="gesture-line short" />
          </span>
        </div>
        <div>
          <h3>{t.ready.paragraphTitle}</h3>
          <p>{t.ready.paragraphText}</p>
        </div>
      </div>
      <div className="gesture">
        <div className="gesture-picture words" aria-hidden="true" lang="nl">
          Hij <mark>neemt</mark> de taak <mark>over</mark>
          <span className="gesture-bubble">…</span>
        </div>
        <div>
          <h3>{t.ready.wordTitle}</h3>
          <p>{t.ready.wordText(t.languages[settings.helpLanguage])}</p>
        </div>
      </div>

      {cloud && <p className="hint">{t.ready.cloudSites}</p>}
      <p className="hint">{t.ready.pin}</p>

      <button type="button" className="button" onClick={() => void updateSettings({ readerTipSeen: true })}>
        {t.ready.start}
      </button>
    </section>
  );
}

type CheckState = { kind: 'testing' } | TestResult;

/**
 * Right after "Connect OpenRouter": one very short request, so a key or an
 * account without credit shows up here and not on the first article.
 */
function CloudCheck({ settings, apiKey }: { settings: Settings; apiKey: string }) {
  const t = useUiText();
  const [state, setState] = useState<CheckState>({ kind: 'testing' });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ kind: 'testing' });
    void testConnection(settings, apiKey).then((result) => active && setState(result));
    return () => {
      active = false;
    };
    // Once per round: a settings change (the level, say) does not test again.
  }, [round]);

  if (state.kind === 'testing') {
    return (
      <p className="hint" role="status">
        {t.ready.testing}
      </p>
    );
  }
  if (state.kind === 'ok') {
    return (
      <div className="notice" role="status">
        <p>{t.ready.cloudOk(state.model, state.seconds.toFixed(1))}</p>
        <KeyLimit keyInfo={state.keyInfo} />
      </div>
    );
  }
  return (
    <div className="notice error-notice" role="alert">
      <p>{state.credits ? t.ready.credits : t.ready.failed(state.message)}</p>
      {state.credits && <CreditsLink />}
      <button type="button" className="button secondary" onClick={() => setRound((n) => n + 1)}>
        {t.ready.testAgain}
      </button>
    </div>
  );
}
