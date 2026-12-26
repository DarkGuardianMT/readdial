import { openSignIn } from '@/lib/providers/chatgpt-connect';
import { OPENAI_PRIVACY_URL } from '@/lib/providers/chatgpt-urls';
import { planNoteSeen } from '@/lib/providers/chatgpt-session';
import { panelTabId } from '@/lib/panel-tab';
import { useSignInState } from '../hooks/useSignInState';
import { useUiText } from '../ui-text';
import { ErrorHelpLink } from './ErrorHelpLink';

/**
 * "Continue with ChatGPT": OpenAI's sign-in page opens in a new tab, and comes
 * back by itself (src/lib/providers/chatgpt-connect.ts). OpenAI asks for these
 * words on the button, in English, and for its privacy rules next to it.
 */
export function ConnectChatGpt() {
  const t = useUiText();
  const state = useSignInState();
  // Straight from the click: Chrome asks for access to OpenAI's addresses only then.
  const open = () => void openSignIn(panelTabId);

  if (state === 'waiting') {
    return (
      <div className="field" role="status">
        <p>{t.chatgpt.waiting}</p>
        <div>
          <button type="button" className="button secondary" onClick={open}>
            {t.chatgpt.openAgain}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="field">
      {state !== 'idle' && (
        <div className="notice error-notice" role="alert">
          <p>{t.chatgpt.failed[state]}</p>
        </div>
      )}
      <div>
        <button type="button" className="chatgpt-button" lang="en" onClick={open}>
          Continue with ChatGPT
        </button>
      </div>
      <p className="hint">{t.chatgpt.chromeAsks}</p>
      <p className="hint">
        {t.chatgpt.whatGoes}
        <a href={OPENAI_PRIVACY_URL} target="_blank" rel="noreferrer">
          {t.chatgpt.privacy} ↗
        </a>
      </p>
    </div>
  );
}

/** OpenAI asks to say this once after the first sign-in. `closable`: outside setup, where nothing else ends it. */
export function PlanNote({ closable = false }: { closable?: boolean }) {
  const t = useUiText();
  return (
    <div className="notice" role="status">
      <p>
        <strong>{t.chatgpt.using}</strong>
        {t.chatgpt.usingWhat}
      </p>
      <ErrorHelpLink link="usage" />
      {closable && (
        <button type="button" className="button secondary" onClick={() => void planNoteSeen()}>
          {t.chatgpt.gotIt}
        </button>
      )}
    </div>
  );
}
