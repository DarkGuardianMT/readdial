import { useId } from 'react';
import { formatGigabytes } from '@/lib/local/models';
import type { Settings } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';
import { ConnectOllama, TRIED_OLLAMA_MODEL } from './ConnectOllama';
import { TestConnection } from './TestConnection';

/** Settings → Model with Ollama chosen: the connection, and which of its models to use. */
export function OllamaSettings({ settings, onChange }: { settings: Settings; onChange: (model: string) => void }) {
  const t = useUiText();
  const id = useId();
  return (
    <ConnectOllama>
      {(models) => {
        // A model removed from Ollama is not shown as if it were chosen.
        const chosen = models.some(({ name }) => name === settings.ollamaModel) ? settings.ollamaModel : '';
        return (
          <>
            <div className="field">
              <label className="field-label" htmlFor={id}>
                {t.ollama.model}
              </label>
              <select id={id} value={chosen} onChange={(e) => onChange(e.target.value)}>
                {chosen === '' && (
                  <option value="" disabled>
                    {t.ollama.choose}
                  </option>
                )}
                {models.map(({ name, sizeBytes }) => (
                  <option key={name} value={name}>
                    {name} · {formatGigabytes(sizeBytes)}
                  </option>
                ))}
              </select>
              <p className="hint">{t.ollama.free}</p>
              <p className="hint">{t.ollama.modelsNote(TRIED_OLLAMA_MODEL)}</p>
            </div>
            <TestConnection settings={settings} credential="" hint={t.ollama.testHint} disabled={chosen === ''} />
          </>
        );
      }}
    </ConnectOllama>
  );
}
