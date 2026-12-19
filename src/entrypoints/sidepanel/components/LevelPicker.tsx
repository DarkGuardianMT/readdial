import { useId } from 'react';
import { LEVELS, type Level } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';

/** The reading level, in the panel's top row: the level in the language of the page being read. */
export function LevelPicker({ level, label, onChange }: { level: Level; label: string; onChange: (level: Level) => void }) {
  const id = useId();
  const t = useUiText();
  return (
    <div className="level-picker" role="radiogroup" aria-label={label}>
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
