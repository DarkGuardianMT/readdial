import { useState } from 'react';
import { formatUsd } from '@/lib/budget/format';
import { BudgetError } from '@/lib/budget/guard';
import { describeProviderError, errorLink, type ErrorLink } from '@/lib/providers/errors';
import { createGuardedProvider } from '@/lib/providers/guarded-provider';
import { fetchOpenRouterKeyInfo, type OpenRouterKeyInfo } from '@/lib/providers/openrouter';
import { ProviderError, type ProviderErrorKind } from '@/lib/providers/types';
import { runsOnDevice, type Settings } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';
import { ErrorHelpLink } from './ErrorHelpLink';

interface TestConnectionProps {
  /** The values currently in the form, saved or not. */
  settings: Settings;
  /** Of its provider (see settings/credential.ts). */
  credential: string;
  /** Under the button: what is sent. */
  hint: string;
  disabled: boolean;
}

export type TestResult =
  | { kind: 'ok'; model: string; seconds: number; costUsd: number | undefined; keyInfo: OpenRouterKeyInfo | null }
  /** reason: the provider's error, when it is one. */
  | { kind: 'error'; message: string; reason?: ProviderErrorKind; link?: ErrorLink };

/** Sends one very short request with these settings; within the limits like any other. */
export async function testConnection(settings: Settings, credential: string): Promise<TestResult> {
  const started = performance.now();
  try {
    const provider = createGuardedProvider(settings, credential.trim());
    const result = await provider.chat([{ role: 'user', content: 'Reply with the single word OK.' }], {
      maxTokens: 16,
      temperature: 0,
    });
    const seconds = (performance.now() - started) / 1000;
    const keyInfo = settings.provider === 'openrouter' ? await fetchOpenRouterKeyInfo(credential.trim()) : null;
    return { kind: 'ok', model: result.model, seconds, costUsd: runsOnDevice(settings) ? undefined : result.usage?.costUsd, keyInfo };
  } catch (error) {
    return {
      kind: 'error',
      message: errorMessage(error),
      reason: error instanceof ProviderError ? error.kind : undefined,
      link: errorLink(error),
    };
  }
}

type TestState = { kind: 'idle' } | { kind: 'testing' } | TestResult;

export function TestConnection({ settings, credential, hint, disabled }: TestConnectionProps) {
  const t = useUiText();
  const [state, setState] = useState<TestState>({ kind: 'idle' });

  async function handleTest() {
    setState({ kind: 'testing' });
    setState(await testConnection(settings, credential));
  }

  return (
    <div className="field">
      <div>
        <button
          type="button"
          className="button secondary"
          onClick={handleTest}
          disabled={disabled || state.kind === 'testing'}
        >
          {state.kind === 'testing' ? t.test.testing : t.test.test}
        </button>
      </div>
      <p className="hint">{hint}</p>

      {state.kind === 'ok' && (
        <div className="notice" role="status">
          <p>
            {t.test.connected}
            <strong>{state.model}</strong>
            {t.test.seconds(state.seconds.toFixed(1))}
            {state.costUsd !== undefined && t.test.cost(formatUsd(state.costUsd))}
          </p>
          <KeyLimit keyInfo={state.keyInfo} />
        </div>
      )}
      {state.kind === 'error' && (
        <div className="notice error-notice" role="alert">
          <p>{state.message}</p>
          {state.link && <ErrorHelpLink link={state.link} />}
        </div>
      )}
    </div>
  );
}

/** The key's credit limit on OpenRouter, or a warning that it has none. */
export function KeyLimit({ keyInfo }: { keyInfo: OpenRouterKeyInfo | null }) {
  const t = useUiText();
  if (!keyInfo) return null;
  if (keyInfo.limit === null) return <p className="warning">{t.test.noLimit}</p>;
  return (
    <p className="hint">
      {t.test.limit(formatUsd(keyInfo.limit), keyInfo.limitRemaining === null ? null : formatUsd(keyInfo.limitRemaining))}
    </p>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof ProviderError) return describeProviderError(error);
  if (error instanceof BudgetError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
