import { useEffect, useId, useState } from 'react';
import { useActiveProject } from '../../store/selectors';
import { formatColor, parseColor } from '../../utils/color';
import { listRegistryEntries } from '../../core/registry/projectRegistry';

interface ColorInputProps {
  value: string;
  onChange(color: string): void;
  /** Hide the opacity slider (for colors where transparency makes no sense). */
  noAlpha?: boolean;
}

const isColor = (text: string): boolean => typeof CSS !== 'undefined' && CSS.supports('color', text);

/**
 * A color swatch (the browser's picker), a text field that takes any CSS color, an opacity slider,
 * and suggestions from the colors already used in the project (the registry). The text field
 * commits on Enter or blur and ignores text that is not a color.
 */
export function ColorInput({ value, onChange, noAlpha = false }: ColorInputProps) {
  const listId = useId();
  const registry = useActiveProject().registry;
  const parsed = parseColor(value);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [value]);

  const swatch = parsed ? formatColor({ ...parsed, a: 1 }) : '#000000';
  const alpha = parsed ? parsed.a : 1;

  const commitText = (text: string): void => {
    setDraft(null);
    const trimmed = text.trim();
    if (trimmed !== '' && trimmed !== value && isColor(trimmed)) onChange(trimmed);
  };

  return (
    <span className="hg-color">
      <input
        className="hg-color__swatch"
        type="color"
        value={swatch}
        aria-label="Pick a color"
        onChange={(e) => {
          const picked = parseColor(e.target.value);
          if (picked) onChange(formatColor({ ...picked, a: alpha }));
        }}
      />
      <input
        className="hg-input hg-input--mono hg-color__text"
        type="text"
        value={draft ?? value}
        list={listId}
        spellCheck={false}
        aria-label="Color"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commitText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitText(e.currentTarget.value);
          if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      {!noAlpha && parsed && (
        <input
          className="hg-color__alpha"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={alpha}
          aria-label="Opacity"
          title={`Opacity ${Math.round(alpha * 100)}%`}
          onChange={(e) => onChange(formatColor({ ...parsed, a: Number(e.target.value) }))}
        />
      )}
      <datalist id={listId}>
        {listRegistryEntries(registry, 'color').map((entry) => (
          <option key={entry.key} value={entry.key} />
        ))}
      </datalist>
    </span>
  );
}
