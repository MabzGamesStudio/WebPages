import type { GradientSpec, GradientStop } from '../../types';
import { Button } from './Button';
import { ColorInput } from './ColorInput';
import { Field } from './Field';
import { NumberInput } from './NumberInput';
import { PairInput } from './PairInput';
import { Select } from './Select';

interface GradientEditorProps {
  /** Full gradient (linear/radial) for node fills... */
  gradient?: GradientSpec;
  /** ...or just stops for an along-path edge gradient. */
  stops?: GradientStop[];
  onChange(next: { gradient?: GradientSpec; stops?: GradientStop[] }): void;
}

const byOffset = (a: GradientStop, b: GradientStop): number => a.offset - b.offset;

/** CSS for the preview bar. */
const previewCss = (stops: GradientStop[]): string => `linear-gradient(90deg, ${[...stops].sort(byOffset).map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`;

/**
 * Stop list with per-stop color and position, add / remove, and (for a full gradient) the kind
 * (linear/radial) with its angle or center and radius. Shared by node fill, edge line paint and
 * animation keyframes. Stops are kept sorted by position.
 */
export function GradientEditor({ gradient, stops, onChange }: GradientEditorProps) {
  const current = gradient?.stops ?? stops ?? [];

  const emit = (nextStops: GradientStop[], patch?: Partial<GradientSpec>): void => {
    const sorted = [...nextStops].sort(byOffset);
    if (gradient) onChange({ gradient: { ...gradient, ...patch, stops: sorted } as GradientSpec });
    else onChange({ stops: sorted });
  };

  const changeStop = (index: number, patch: Partial<GradientStop>): void => emit(current.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const addStop = (): void => {
    // between the last two stops, mixing nothing: the person recolors it right away
    const last = current[current.length - 1];
    const before = current[current.length - 2];
    const offset = last && before ? (last.offset + before.offset) / 2 : 0.5;
    emit([...current, { offset, color: last?.color ?? '#ffffff' }]);
  };

  return (
    <div className="hg-gradient-editor">
      <div className="hg-gradient-editor__preview" style={{ background: current.length > 0 ? previewCss(current) : 'transparent' }} />
      {gradient && (
        <>
          <Field label="Kind">
            <Select
              value={gradient.kind}
              options={[
                { value: 'linear', label: 'Linear' },
                { value: 'radial', label: 'Radial' },
              ]}
              onChange={(kind) => {
                if (kind === gradient.kind) return;
                onChange({
                  gradient: kind === 'linear' ? { kind: 'linear', angleDeg: 90, stops: gradient.stops } : { kind: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: gradient.stops },
                });
              }}
            />
          </Field>
          {gradient.kind === 'linear' ? (
            <Field label="Angle">
              <NumberInput value={gradient.angleDeg} step={5} unit="°" onChange={(angleDeg) => emit(current, { angleDeg })} />
            </Field>
          ) : (
            <>
              <Field label="Center">
                <PairInput a={gradient.center.x} b={gradient.center.y} labels={['x', 'y']} step={0.05} min={0} max={1} onChange={(x, y) => emit(current, { center: { x, y } })} />
              </Field>
              <Field label="Radius">
                <NumberInput value={gradient.radius} step={0.05} min={0.01} max={2} onChange={(radius) => emit(current, { radius })} />
              </Field>
            </>
          )}
        </>
      )}
      <ul className="hg-gradient-editor__stops">
        {current.map((stop, index) => (
          <li key={index} className="hg-gradient-editor__stop">
            <NumberInput value={Number(stop.offset.toFixed(3))} min={0} max={1} step={0.05} onChange={(offset) => changeStop(index, { offset })} />
            <ColorInput value={stop.color} onChange={(color) => changeStop(index, { color })} />
            <button type="button" className="hg-icon-text" title="Remove stop" disabled={current.length <= 2} onClick={() => emit(current.filter((_, i) => i !== index))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" onClick={addStop}>
        + Add stop
      </Button>
    </div>
  );
}
