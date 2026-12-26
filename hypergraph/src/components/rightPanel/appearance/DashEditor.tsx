import type { DashStyle } from '../../../types';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';

interface DashEditorProps {
  value: DashStyle;
  onChange(dash: DashStyle): void;
}

const KINDS = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
  { value: 'custom', label: 'Custom pattern' },
] as const;

const parsePattern = (text: string): number[] =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0);

/** Solid / dashed / dotted, or a custom pattern of alternating dash and gap lengths ("10 4 2 4"). */
export function DashEditor({ value, onChange }: DashEditorProps) {
  const kind = typeof value === 'object' ? 'custom' : value;
  return (
    <span className="hg-stack">
      <Select
        value={kind}
        options={[...KINDS]}
        onChange={(next) => onChange(next === 'custom' ? { pattern: typeof value === 'object' ? value.pattern : [10, 5] } : next)}
      />
      {typeof value === 'object' && (
        <TextInput
          monospace
          value={value.pattern.join(' ')}
          placeholder="dash gap dash gap…"
          onCommit={(text) => {
            const pattern = parsePattern(text);
            if (pattern.length > 0 && pattern.some((n) => n > 0)) onChange({ pattern });
          }}
        />
      )}
    </span>
  );
}
