import { useState } from 'react';
import { describeConnectError, SUGGESTED_KEY_LIMIT_USD } from '@/lib/providers/openrouter-auth';
import { connectOpenRouter } from '@/lib/providers/openrouter-connect';
import { withCloudDefaults, type Settings } from '@/lib/settings/schema';
import { saveApiKey, updateSettings } from '@/lib/settings/storage';
import { useUiText } from '../ui-text';

interface ConnectOpenRouterProps {
  /** The saved settings: connecting saves the provider and a model at once. */
  settings: Settings;
  hasKey: boolean;
  primary?: boolean;
}

type ConnectState = { kind: 'idle' } | { kind: 'waiting' } | { kind: 'done' } | { kind: 'error'; message: string };

export function ConnectOpenRouter({ settings, hasKey, primary = true }: ConnectOpenRouterProps) {
  const t = useUiText();
  const [state, setState] = useState<ConnectState>({ kind: 'idle' });

  async function handleConnect() {
    setState({ kind: 'waiting' });
    try {
      const key = await connectOpenRouter();
      await saveApiKey(key);
      // Signing in can take minutes: start from what is stored then, not from when it began.
      await updateSettings((current) => {
        const { provider, model } = withCloudDefaults(current);
        return { provider, model };
      });
      setState({ kind: 'done' });
    } catch (error) {
      setState({ kind: 'error', message: describeConnectError(error) });
    }
  }

  return (
    <div className="field">
      <div>
        <button
          type="button"
          className={`button${primary ? '' : ' secondary'}`}
          onClick={() => void handleConnect()}
          disabled={state.kind === 'waiting'}
        >
          {state.kind === 'waiting' ? t.connect.waiting : hasKey ? t.connect.again : t.connect.connect}
        </button>
      </div>
      <p className="hint">{t.connect.hint(SUGGESTED_KEY_LIMIT_USD)}</p>
      {state.kind === 'done' && (
        <div className="notice" role="status">
          <p>{t.connect.done}</p>
        </div>
      )}
      {state.kind === 'error' && (
        <div className="notice error-notice" role="alert">
          <p>{state.message}</p>
        </div>
      )}
    </div>
  );
}
