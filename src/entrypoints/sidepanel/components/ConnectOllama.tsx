import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { formatGigabytes } from '@/lib/local/models';
import { checkOllama, ollamaAllowCommand, type OllamaModel, type OllamaState } from '@/lib/providers/ollama';
import { hasOllamaAccess, requestOllamaAccess } from '@/lib/providers/ollama-access';
import { useUiText } from '../ui-text';

/** The model ReadDial was tried with; chosen first when it is there, and the one to download when there is none. */
export const TRIED_OLLAMA_MODEL = 'qwen3.5:4b';
const OLLAMA_SITE = 'https://ollama.com/download';
/** Where Ollama says how to set OLLAMA_ORIGINS; for systems where one command does not do it. */
const OLLAMA_FAQ = 'https://docs.ollama.com/faq#how-do-i-configure-ollama-server';

type State = { kind: 'not-asked' } | { kind: 'checking' } | OllamaState;

interface ConnectOllamaProps {
  /** The next thing to do once Ollama answers and has models that can be used. */
  children: (models: OllamaModel[]) => ReactNode;
  /** Setup names its step after what there is to do now. */
  onConnected?: (connected: boolean) => void;
}

/**
 * The way to a model in Ollama: Chrome's permission, whether Ollama runs,
 * whether it lets ReadDial in (it refuses browser extensions until the reader
 * runs one command) and whether it has a model. Looks by itself when the
 * permission is here already.
 */
export function ConnectOllama({ children, onConnected }: ConnectOllamaProps) {
  const t = useUiText();
  const [state, setState] = useState<State>({ kind: 'checking' });
  const round = useRef(0);

  async function look(access: Promise<boolean>) {
    const mine = ++round.current;
    const show = (next: State) => {
      if (round.current === mine) setState(next);
    };
    show({ kind: 'checking' });
    if (!(await access.catch(() => false))) return show({ kind: 'not-asked' });
    show(await checkOllama());
  }
  useEffect(() => {
    void look(hasOllamaAccess());
    return () => void round.current++;
  }, []);
  const connected = state.kind === 'connected';
  useEffect(() => onConnected?.(connected), [connected]);

  // Straight from the click: Chrome asks only then, and not again once it has the reader's yes.
  const again = (label: string) => (
    <div>
      <button type="button" className="button" onClick={() => void look(requestOllamaAccess())}>
        {label}
      </button>
    </div>
  );

  switch (state.kind) {
    case 'checking':
      return (
        <p className="hint" role="status">
          {t.ollama.checking}
        </p>
      );
    case 'not-asked':
      return (
        <>
          <p>{t.ollama.intro}</p>
          {again(t.ollama.connect)}
          <p className="hint">
            {t.ollama.none}
            <a href={OLLAMA_SITE} target="_blank" rel="noreferrer">
              ollama.com ↗
            </a>
            {t.ollama.noneEnd}
          </p>
        </>
      );
    case 'not-running':
      return (
        <>
          <div className="notice error-notice" role="alert">
            <p>
              <strong>{t.ollama.off}</strong>
              {t.ollama.offHow}
            </p>
          </div>
          {again(t.ollama.again)}
        </>
      );
    case 'blocked':
      return (
        <>
          <div className="notice" role="alert">
            <p>
              <strong>{t.ollama.blocked}</strong>
              {t.ollama.blockedHow}
            </p>
          </div>
          <AllowSteps />
          {again(t.ollama.again)}
          <p className="hint">{t.ollama.commandNote}</p>
        </>
      );
    case 'connected':
      return (
        <>
          <p className="connected" role="status">
            ✓ {t.ollama.connected}
          </p>
          {state.models.length > 0 ? (
            children(state.models)
          ) : (
            <>
              <p>{t.ollama.noModels('3.3 GB')}</p>
              <Command text={`ollama pull ${TRIED_OLLAMA_MODEL}`} />
              {again(t.ollama.again)}
            </>
          )}
        </>
      );
  }
}

/** How to let this extension into Ollama, on this kind of computer. */
function AllowSteps() {
  const t = useUiText();
  const [os, setOs] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void browser.runtime.getPlatformInfo().then((info) => active && setOs(info.os));
    return () => {
      active = false;
    };
  }, []);
  if (os === null) return null;
  const address = browser.runtime.getURL('/' as never);
  const command = ollamaAllowCommand(os, address);
  if (command === null) {
    return (
      <>
        <p>
          {t.ollama.setting}
          <a href={OLLAMA_FAQ} target="_blank" rel="noreferrer">
            {t.ollama.settingHow} ↗
          </a>
        </p>
        <Command text={`OLLAMA_ORIGINS=${address.replace(/\/+$/, '')}`} />
      </>
    );
  }
  return (
    <ol className="numbered">
      <li>
        {t.ollama.run(os === 'mac' ? 'Terminal' : 'PowerShell')}
        <Command text={command} />
      </li>
      <li>{os === 'mac' ? t.ollama.restartMac : t.ollama.restartWindows}</li>
    </ol>
  );
}

/** A command to run elsewhere, with a button that copies it. */
function Command({ text }: { text: string }) {
  const t = useUiText();
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code>{text}</code>
      <button
        type="button"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}
      >
        <span aria-live="polite">{copied ? t.ollama.copied : t.ollama.copy}</span>
      </button>
    </div>
  );
}

/** Setup: the models in the reader's Ollama, and "Use this model". */
export function ChooseOllamaModel({
  models,
  current,
  onUse,
}: {
  models: OllamaModel[];
  current: string;
  onUse: (model: string) => void;
}) {
  const t = useUiText();
  const name = useId();
  const here = (model: string) => models.some((other) => other.name === model);
  const [picked, setPicked] = useState(
    here(current) ? current : here(TRIED_OLLAMA_MODEL) ? TRIED_OLLAMA_MODEL : (models[0]?.name ?? ''),
  );
  return (
    <>
      <div className="level-list" role="radiogroup" aria-label={t.ollama.model}>
        {models.map((model) => (
          <label key={model.name} className="level-option">
            <input type="radio" name={name} value={model.name} checked={picked === model.name} onChange={() => setPicked(model.name)} />
            <span className="ollama-model">
              {model.name}
              <span className="hint">{formatGigabytes(model.sizeBytes)}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="hint">{t.ollama.modelsNote(TRIED_OLLAMA_MODEL)}</p>
      <p className="hint">{t.ollama.caution}</p>
      <button type="button" className="button" onClick={() => onUse(picked)}>
        {t.ollama.use}
      </button>
    </>
  );
}
