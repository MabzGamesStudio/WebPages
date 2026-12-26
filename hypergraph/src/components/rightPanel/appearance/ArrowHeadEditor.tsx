import type { ArrowHeadShape, ArrowHeadStyle } from '../../../types';
import { Checkbox } from '../../common/Checkbox';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Select } from '../../common/Select';
import { PaintEditor } from './PaintEditor';

interface ArrowHeadEditorProps {
  /** Each side of the edge has its own head style. */
  side: 'tail' | 'head';
  value: ArrowHeadStyle;
  onChange(patch: Partial<ArrowHeadStyle>): void;
}

const SHAPES: Array<{ value: ArrowHeadShape; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'open', label: 'Open arrow' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'circle', label: 'Circle' },
  { value: 'bar', label: 'Bar' },
  { value: 'curved', label: 'Curved' },
];

/** Arrow head shape (none, triangle, open, diamond, circle, bar, curved), size, filled, fill paint, stroke width. */
export function ArrowHeadEditor({ value, onChange }: ArrowHeadEditorProps) {
  const solid = !['open', 'bar', 'curved'].includes(value.shape);
  return (
    <>
      <Field label="Shape">
        <Select value={value.shape} options={SHAPES} onChange={(shape) => onChange({ shape })} />
      </Field>
      {value.shape !== 'none' && (
        <>
          <Field label="Size">
            <NumberInput value={value.size} min={1} onChange={(size) => onChange({ size })} />
          </Field>
          {solid && (
            <Field label="Filled">
              <Checkbox checked={value.filled} onChange={(filled) => onChange({ filled })} />
            </Field>
          )}
          <Field label="Color">
            <PaintEditor value={value.fill} allowNone={false} onChange={(fill) => fill.kind !== 'alongPath' && onChange({ fill })} />
          </Field>
          <Field label="Outline">
            <NumberInput value={value.strokeWidth} min={0} step={0.5} onChange={(strokeWidth) => onChange({ strokeWidth })} />
          </Field>
        </>
      )}
    </>
  );
}
