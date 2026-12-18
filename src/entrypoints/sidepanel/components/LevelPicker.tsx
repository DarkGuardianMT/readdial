import { useId } from 'react';
import { LEVELS, type Level } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';

/** The reading level, in the panel's top row: it applies to everything the panel shows. */
export function LevelPicker({ level, onChange }: { level: Level; onChange: (level: Level) => void }) {
  const id = useId();
  const t = useUiText();
  return (
    <div className="level-picker" role="radiogroup" aria-label={t.app.level}>
      <div className="segmented">
        {LEVELS.map((option) => (
          <label key={option} className="segment">
            <input
              type="radio"
              name={`${id}-level`}
              value={option}
              checked={level === option}
              onChange={() => onChange(option)}
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
