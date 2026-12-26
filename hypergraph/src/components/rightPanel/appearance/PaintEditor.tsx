import type { LinePaint, Paint } from '../../../types';
import { formatColor, parseColor } from '../../../utils/color';
import { ColorInput } from '../../common/ColorInput';
import { GradientEditor } from '../../common/GradientEditor';
import { Select } from '../../common/Select';

interface PaintEditorProps {
  value: Paint | LinePaint;
  /** Edges also allow the 'alongPath' gradient. */
  allowAlongPath?: boolean;
  /** Offer "None" (an invisible fill / line). */
  allowNone?: boolean;
  onChange(paint: Paint | LinePaint): void;
}

type Kind = LinePaint['kind'];

/** A color the person was already using, to start the next kind of paint from. */
function seedColor(paint: Paint | LinePaint): string {
  if (paint.kind === 'solid') return paint.color;
  if (paint.kind === 'gradient') return paint.gradient.stops[0]?.color ?? '#3b6fd4';
  if (paint.kind === 'alongPath') return paint.stops[0]?.color ?? '#3b6fd4';
  return '#3b6fd4';
}

/**
 * The second color of a new gradient: the same hue shaded toward black (light colors) or white
 * (dark ones). A contrast color would fade to something that vanishes on the plane's background.
 */
function shadedFrom(color: string): string {
  const rgba = parseColor(color);
  if (!rgba) return '#ffffff';
  const light = rgba.r * 0.3 + rgba.g * 0.59 + rgba.b * 0.11 > 140;
  const target = light ? 0 : 255;
  const amount = light ? 0.55 : 0.6;
  const mix = (channel: number): number => Math.round(channel + (target - channel) * amount);
  return formatColor({ ...rgba, r: mix(rgba.r), g: mix(rgba.g), b: mix(rgba.b) });
}

/** Kind switch (none / solid / gradient / along path) + ColorInput or GradientEditor. */
export function PaintEditor({ value, allowAlongPath = false, allowNone = true, onChange }: PaintEditorProps) {
  const options: Array<{ value: Kind; label: string }> = [
    ...(allowNone ? [{ value: 'none' as const, label: 'None' }] : []),
    { value: 'solid', label: 'Solid' },
    { value: 'gradient', label: 'Gradient' },
    ...(allowAlongPath ? [{ value: 'alongPath' as const, label: 'Along the line' }] : []),
  ];

  const switchTo = (kind: Kind): void => {
    if (kind === value.kind) return;
    const color = seedColor(value);
    const stops = [
      { offset: 0, color },
      { offset: 1, color: shadedFrom(color) },
    ];
    if (kind === 'none') onChange({ kind: 'none' });
    else if (kind === 'solid') onChange({ kind: 'solid', color });
    else if (kind === 'gradient') onChange({ kind: 'gradient', gradient: { kind: 'linear', angleDeg: 90, stops } });
    else onChange({ kind: 'alongPath', stops });
  };

  return (
    <span className="hg-stack">
      <Select value={value.kind} options={options} onChange={switchTo} />
      {value.kind === 'solid' && <ColorInput value={value.color} onChange={(color) => onChange({ kind: 'solid', color })} />}
      {value.kind === 'gradient' && <GradientEditor gradient={value.gradient} onChange={({ gradient }) => gradient && onChange({ kind: 'gradient', gradient })} />}
      {value.kind === 'alongPath' && <GradientEditor stops={value.stops} onChange={({ stops }) => stops && onChange({ kind: 'alongPath', stops })} />}
    </span>
  );
}
