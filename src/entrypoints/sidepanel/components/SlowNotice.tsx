import { useEffect, useState } from 'react';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import { speedAdvice } from '@/lib/local/speed';
import { usesBuiltInModel, type Settings } from '@/lib/settings/schema';
import { closeSlowNotice, loadSlowNoticeClosed, updateSettings } from '@/lib/settings/storage';
import { useSpeedSamples } from '../hooks/useLocalModel';
import { useUiText } from '../ui-text';

const SMALLER: LocalModelId = 'Qwen3.5-2B-q4f16_1-MLC';

/**
 * Shown when the local model turns out to be slow on this computer, measured
 * on its real answers: what a paragraph takes, and what would be faster. Once
 * closed it stays closed for that model.
 */
export function SlowNotice({ settings, onOpenSettings }: { settings: Settings; onOpenSettings: () => void }) {
  const t = useUiText();
  const samples = useSpeedSamples();
  const [closed, setClosed] = useState<LocalModelId[] | null>(null);
  useEffect(() => {
    void loadSlowNoticeClosed().then(setClosed);
  }, []);

  if (!usesBuiltInModel(settings) || closed === null || closed.includes(settings.localModel)) return null;
  const advice = speedAdvice(samples, settings.localModel);
  if (!advice) return null;

  const model = settings.localModel;
  const close = () => {
    setClosed([...closed, model]);
    void closeSlowNotice(model);
  };
  return (
    <div className="notice slow-notice" role="status">
      <p>
        {t.slow.seconds(getLocalModel(model).label, Math.round(advice.seconds))}
        {advice.suggestion === 'smaller' ? t.slow.smaller(getLocalModel(SMALLER).label) : t.slow.cloud}
      </p>
      <div className="notice-actions">
        {advice.suggestion === 'smaller' && (
          <button type="button" className="button secondary" onClick={() => void updateSettings({ localModel: SMALLER })}>
            {t.slow.use(getLocalModel(SMALLER).label)}
          </button>
        )}
        <button type="button" className="button secondary" onClick={onOpenSettings}>
          {t.slow.openSettings}
        </button>
        <button type="button" className="link-button" onClick={close}>
          {t.slow.keep(getLocalModel(model).label)}
        </button>
      </div>
    </div>
  );
}
