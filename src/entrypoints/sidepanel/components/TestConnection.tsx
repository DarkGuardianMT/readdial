import { useState } from 'react';
import { formatUsd } from '@/lib/budget/format';
import { BudgetError } from '@/lib/budget/guard';
import { describeProviderError } from '@/lib/providers/errors';
import { createGuardedProvider } from '@/lib/providers/guarded-provider';
import { fetchOpenRouterKeyInfo, type OpenRouterKeyInfo } from '@/lib/providers/openrouter';
import { ProviderError } from '@/lib/providers/types';
import type { Settings } from '@/lib/settings/schema';

interface TestConnectionProps {
  /** The values currently in the form, saved or not. */
  settings: Settings;
  apiKey: string;
  disabled: boolean;
}

type TestState =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'ok'; model: string; seconds: number; costUsd: number | undefined; keyInfo: OpenRouterKeyInfo | null }
  | { kind: 'error'; message: string };

export function TestConnection({ settings, apiKey, disabled }: TestConnectionProps) {
  const [state, setState] = useState<TestState>({ kind: 'idle' });

  async function handleTest() {
    setState({ kind: 'testing' });
    const started = performance.now();
    try {
      const provider = createGuardedProvider(settings, apiKey.trim());
      const result = await provider.chat([{ role: 'user', content: 'Reply with the single word OK.' }], {
        maxTokens: 16,
        temperature: 0,
      });
      const seconds = (performance.now() - started) / 1000;
      const keyInfo = await fetchOpenRouterKeyInfo(apiKey.trim());
      setState({ kind: 'ok', model: result.model, seconds, costUsd: result.usage?.costUsd, keyInfo });
    } catch (error) {
      setState({ kind: 'error', message: errorMessage(error) });
    }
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
          {state.kind === 'testing' ? 'Testing…' : 'Test connection'}
        </button>
      </div>
      <p className="hint">Sends one very short request with the key and model above, even before you save.</p>

      {state.kind === 'ok' && (
        <div className="notice" role="status">
          <p>
            Connected to <strong>{state.model}</strong> in {state.seconds.toFixed(1)} s.
            {state.costUsd !== undefined && ` This test cost $${formatUsd(state.costUsd)}.`}
          </p>
          {state.keyInfo && state.keyInfo.limit === null && (
            <p className="warning">
              This key has no credit limit on OpenRouter. Set one on the Keys page of your OpenRouter account,
              so a leaked key can never spend more than that.
            </p>
          )}
          {state.keyInfo && state.keyInfo.limit !== null && (
            <p className="hint">
              Key credit limit: ${formatUsd(state.keyInfo.limit)}
              {state.keyInfo.limitRemaining !== null && ` ($${formatUsd(state.keyInfo.limitRemaining)} left)`}.
            </p>
          )}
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

function errorMessage(error: unknown): string {
  if (error instanceof ProviderError) return describeProviderError(error);
  if (error instanceof BudgetError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
