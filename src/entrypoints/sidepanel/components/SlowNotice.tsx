import { useEffect, useState } from 'react';
import { getLocalModel, type LocalModelId } from '@/lib/local/models';
import { speedAdvice } from '@/lib/local/speed';
import type { Settings } from '@/lib/settings/schema';
import { closeSlowNotice, loadSlowNoticeClosed, saveSettings } from '@/lib/settings/storage';
import { useSpeedSamples } from '../hooks/useLocalModel';

const SMALLER: LocalModelId = 'Qwen3.5-2B-q4f16_1-MLC';

/**
 * Shown when the local model turns out to be slow on this computer, measured
 * on its real answers: what a paragraph takes, and what would be faster. Once
 * closed it stays closed for that model.
 */
export function SlowNotice({ settings, onOpenSettings }: { settings: Settings; onOpenSettings: () => void }) {
  const samples = useSpeedSamples();
  const [closed, setClosed] = useState<LocalModelId[] | null>(null);
  useEffect(() => {
    void loadSlowNoticeClosed().then(setClosed);
  }, []);

  if (settings.provider !== 'webllm' || closed === null || closed.includes(settings.localModel)) return null;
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
        {getLocalModel(model).label} needs about {Math.round(advice.seconds)} seconds per paragraph on this computer.{' '}
        {advice.suggestion === 'smaller'
          ? `${getLocalModel(SMALLER).label} is smaller and faster, but its word help is weaker; a cloud model is faster and better, but the text leaves this computer.`
          : 'A cloud model would be much faster, but the text leaves this computer.'}
      </p>
      <div className="notice-actions">
        {advice.suggestion === 'smaller' && (
          <button type="button" className="button secondary" onClick={() => void saveSettings({ ...settings, localModel: SMALLER })}>
            Use {getLocalModel(SMALLER).label}
          </button>
        )}
        <button type="button" className="button secondary" onClick={onOpenSettings}>
          Open Settings
        </button>
        <button type="button" className="link-button" onClick={close}>
          Keep {getLocalModel(model).label}
        </button>
      </div>
    </div>
  );
}
