import { useState } from 'react';
import { dropChatGptAccess } from '@/lib/providers/chatgpt-connect';
import { CHATGPT_MODEL_LABEL } from '@/lib/providers/chatgpt-model';
import { disconnectChatGpt, type ChatGptConnection } from '@/lib/providers/chatgpt-session';
import type { Settings } from '@/lib/settings/schema';
import { useSpend } from '../hooks/useSpend';
import { useUiText } from '../ui-text';
import { ConnectChatGpt, PlanNote } from './ConnectChatGpt';
import { ErrorHelpLink } from './ErrorHelpLink';
import { TestConnection } from './TestConnection';

/** Settings → Model with ChatGPT chosen: there is one model, so only the connection. */
export function ChatGptSettings({ settings, chatGpt }: { settings: Settings; chatGpt: ChatGptConnection }) {
  const t = useUiText();
  const spend = useSpend();
  const [leaving, setLeaving] = useState(false);
  /** OpenAI did not confirm that the connection ended. */
  const [hereOnly, setHereOnly] = useState(false);

  async function disconnect() {
    setLeaving(true);
    setHereOnly(!(await disconnectChatGpt()));
    await dropChatGptAccess();
    setLeaving(false);
  }

  if (chatGpt.id === '') {
    return (
      <>
        {chatGpt.ended && (
          <div className="notice error-notice" role="alert">
            <p>
              <strong>{t.chatgpt.ended}</strong>
              {t.chatgpt.endedHow}
            </p>
          </div>
        )}
        {hereOnly && (
          <div className="notice" role="status">
            <p>{t.chatgpt.disconnectedHereOnly}</p>
          </div>
        )}
        <p className="hint">{t.chatgpt.notConnected}</p>
        <ConnectChatGpt />
      </>
    );
  }
  return (
    <>
      {chatGpt.firstUse && <PlanNote closable />}
      <div className="field">
        <p className="connected">✓ {t.chatgpt.connected}</p>
        <p className="hint">{t.chatgpt.model(CHATGPT_MODEL_LABEL, spend?.planRequests ?? 0)}</p>
        <ErrorHelpLink link="usage" />
      </div>
      <TestConnection settings={settings} credential={chatGpt.id} hint={t.chatgpt.testHint} disabled={leaving} />
      <div className="field">
        <div>
          <button type="button" className="button secondary" disabled={leaving} onClick={() => void disconnect()}>
            {t.chatgpt.disconnect}
          </button>
        </div>
      </div>
    </>
  );
}
