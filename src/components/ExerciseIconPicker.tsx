import type { ExerciseIconKind } from '../types';
import { EXERCISE_ICON_OPTIONS, ExerciseGlyph, getExerciseIconLabel } from './Icons';

interface ExerciseIconPickerProps {
  value: ExerciseIconKind;
  onChange: (kind: ExerciseIconKind) => void;
  label?: string;
}

export function ExerciseIconPicker({
  value,
  onChange,
  label = 'Workout Logo',
}: ExerciseIconPickerProps) {
  return (
    <div className="field icon-picker-field">
      <div className="icon-picker-head">
        <span>{label}</span>
        <span className="icon-picker-selected">{getExerciseIconLabel(value)}</span>
      </div>
      <div className="icon-picker-grid" role="radiogroup" aria-label={label}>
        {EXERCISE_ICON_OPTIONS.map((opt) => {
          const isSelected = value === opt.kind;
          return (
            <button
              key={opt.kind}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={opt.label}
              title={opt.label}
              className={`icon-picker-tile ${isSelected ? 'is-selected' : ''}`}
              onClick={() => onChange(opt.kind)}
            >
              <ExerciseGlyph kind={opt.kind} size={18} />
              <span className="icon-picker-tile-lbl">{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
