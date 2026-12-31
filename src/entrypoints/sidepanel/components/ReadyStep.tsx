import { useEffect, useState } from 'react';
import { planNoteSeen } from '@/lib/providers/chatgpt-session';
import { getLocalModel } from '@/lib/local/models';
import { runsOnDevice, usesBuiltInModel, type Settings } from '@/lib/settings/schema';
import { updateSettings } from '@/lib/settings/storage';
import { useUiText } from '../ui-text';
import { PlanNote } from './ConnectChatGpt';
import { ErrorHelpLink } from './ErrorHelpLink';
import { KeyLimit, testConnection, type TestResult } from './TestConnection';

interface ReadyStepProps {
  settings: Settings;
  credential: string;
  /**
   * The reader went through setup in this panel: the step has its number, and
   * a new cloud connection is tested once. A reader who set up before this
   * step existed sees it once without either.
   */
  afterSetup: boolean;
  step: { n: number; total: number };
  /** The provider does not accept this account: back to the choice between the ways. */
  onChooseOther: () => void;
}

/**
 * The last step of setup: the model is ready, and the two things to do while
 * reading, click a paragraph and click a word. Shown until "Start reading".
 */
export function ReadyStep({ settings, credential, afterSetup, step, onChooseOther }: ReadyStepProps) {
  const t = useUiText();
  const cloud = !runsOnDevice(settings);
  const chatGpt = settings.provider === 'chatgpt';
  const [refused, setRefused] = useState(false);

  // Signing in again would get the same answer, so that is not offered.
  if (refused) {
    return (
      <section className="setup" aria-labelledby="ready-title">
        <p className="setup-step">{t.setup.step(step.n - 1, step.total)}</p>
        <h2 id="ready-title">{t.setup.prepareChatGpt}</h2>
        <div className="notice error-notice" role="alert">
          <p>
            <strong>{t.chatgpt.refused}</strong>
            {t.chatgpt.refusedWhy}
          </p>
        </div>
        <button type="button" className="button" onClick={onChooseOther}>
          {t.chatgpt.chooseOther}
        </button>
      </section>
    );
  }

  return (
    <section className="setup" aria-labelledby="ready-title">
      {afterSetup && <p className="setup-step">{t.setup.step(step.n, step.total)}</p>}
      <h2 id="ready-title">{afterSetup ? t.ready.title : t.ready.titleLater}</h2>

      {settings.provider === 'ollama' && <OllamaCheck settings={settings} />}
      {usesBuiltInModel(settings) && (
        <div className="notice" role="status">
          <p>{t.ready.local(getLocalModel(settings.localModel).label)}</p>
        </div>
      )}
      {chatGpt && <PlanNote />}
      {cloud && afterSetup && (
        <CloudCheck settings={settings} credential={credential} onRefused={() => setRefused(true)} />
      )}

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

      <button type="button" className="button" onClick={() => {
          if (chatGpt) void planNoteSeen();
          void updateSettings({ readerTipSeen: true });
        }}>
        {t.ready.start}
      </button>
    </section>
  );
}

type CheckState = { kind: 'testing' } | TestResult;

/**
 * Opens the model in Ollama while the reader reads this step: the first time
 * takes long, and a model that does not fit shows up here. Nothing leaves the
 * computer, and "Start reading" does not wait for it.
 */
function OllamaCheck({ settings }: { settings: Settings }) {
  const t = useUiText();
  const model = settings.ollamaModel;
  const [state, setState] = useState<CheckState>({ kind: 'testing' });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ kind: 'testing' });
    void testConnection(settings, '').then((result) => active && setState(result));
    return () => {
      active = false;
    };
  }, [round, model]);

  if (state.kind !== 'error') {
    return (
      <div className="notice" role="status">
        <p>{state.kind === 'ok' ? t.ready.local(model) : t.ollama.opening(model)}</p>
      </div>
    );
  }
  // Not closed or blocked, which its own words explain: then most likely too big.
  const known = state.reason === 'ollama-off' || state.reason === 'ollama-blocked' || state.reason === 'ollama-model';
  return (
    <div className="notice error-notice" role="alert">
      <p>{known ? state.message : t.ollama.notOpened(model)}</p>
      <button type="button" className="button secondary" onClick={() => setRound((n) => n + 1)}>
        {t.ready.testAgain}
      </button>
    </div>
  );
}

/**
 * Right after connecting: one very short request, so an account without credit,
 * or a ChatGPT account OpenAI does not allow, shows up here and not on the
 * first article.
 */
function CloudCheck({
  settings,
  credential,
  onRefused,
}: {
  settings: Settings;
  credential: string;
  onRefused: () => void;
}) {
  const t = useUiText();
  const [state, setState] = useState<CheckState>({ kind: 'testing' });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ kind: 'testing' });
    void testConnection(settings, credential).then((result) => {
      if (!active) return;
      if (result.kind === 'error' && result.reason === 'plan-refused') onRefused();
      else setState(result);
    });
    return () => {
      active = false;
    };
    // Once per round: a settings change (the level, say) does not test again.
  }, [round]);

  if (state.kind === 'testing') {
    return (
      <p className="hint" role="status">
        {settings.provider === 'chatgpt' ? t.chatgpt.testing : t.ready.testing}
      </p>
    );
  }
  if (state.kind === 'ok') {
    // The note about the plan above says enough.
    if (settings.provider === 'chatgpt') return null;
    return (
      <div className="notice" role="status">
        <p>{t.ready.cloudOk(state.model, state.seconds.toFixed(1))}</p>
        <KeyLimit keyInfo={state.keyInfo} />
      </div>
    );
  }
  return (
    <div className="notice error-notice" role="alert">
      <p>{state.link === 'credits' ? t.ready.credits : t.ready.failed(state.message)}</p>
      {state.link && <ErrorHelpLink link={state.link} />}
      <button type="button" className="button secondary" onClick={() => setRound((n) => n + 1)}>
        {t.ready.testAgain}
      </button>
    </div>
  );
}
