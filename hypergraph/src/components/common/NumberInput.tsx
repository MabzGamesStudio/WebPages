import { useEffect, useState } from 'react';

interface NumberInputProps {
  value: number;
  onChange(value: number): void;
  min?: number;
  max?: number;
  step?: number;
  /** Shown after the number ("px", "°", "%"). */
  unit?: string;
  disabled?: boolean;
  /** Text to show instead of the number (a multi-selection whose objects differ). */
  placeholder?: string;
}

const clampTo = (value: number, min?: number, max?: number): number => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));

/**
 * Number field that commits when the person is done (Enter or leaving the field) rather than on
 * every keystroke, so typing "128" is one change, and therefore one undo step, not three. The
 * arrow keys and spin buttons commit at once. Escape puts the old value back. Text that is not a
 * number is ignored (the old value returns).
 */
export function NumberInput({ value, onChange, min, max, step = 1, unit, disabled, placeholder }: NumberInputProps) {
  const shown = Number.isFinite(value) ? String(Number(value.toFixed(4))) : '';
  const [draft, setDraft] = useState<string | null>(null);

  // a new value from outside (undo, another field) replaces an abandoned draft
  useEffect(() => setDraft(null), [value]);

  const commit = (text: string): void => {
    setDraft(null);
    if (text.trim() === '') return;
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return;
    const next = clampTo(parsed, min, max);
    if (next !== value) onChange(next);
  };

  return (
    <span className="hg-number">
      <input
        className="hg-input hg-input--number"
        type="number"
        inputMode="decimal"
        value={draft ?? shown}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          // spin buttons and arrow keys change the value in one step: commit those straight away
          const native = (e.nativeEvent as InputEvent).inputType;
          if (native === undefined || native === 'insertReplacementText') commit(text);
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value);
          if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      {unit && <span className="hg-number__unit">{unit}</span>}
    </span>
  );
}
