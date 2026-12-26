import { NumberInput } from './NumberInput';

interface PairInputProps {
  a: number;
  b: number;
  labels: [string, string];
  onChange(a: number, b: number): void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}

/** Two numbers side by side: x / y, w / h. */
export function PairInput({ a, b, labels, onChange, min, max, step, disabled }: PairInputProps) {
  return (
    <span className="hg-pair">
      <span className="hg-pair__cell">
        <span className="hg-pair__label">{labels[0]}</span>
        <NumberInput value={a} min={min} max={max} step={step} disabled={disabled} onChange={(v) => onChange(v, b)} />
      </span>
      <span className="hg-pair__cell">
        <span className="hg-pair__label">{labels[1]}</span>
        <NumberInput value={b} min={min} max={max} step={step} disabled={disabled} onChange={(v) => onChange(a, v)} />
      </span>
    </span>
  );
}
