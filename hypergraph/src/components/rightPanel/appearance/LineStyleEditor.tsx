import type { LineStyle } from '../../../types';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Select } from '../../common/Select';
import { DashEditor } from './DashEditor';
import { PaintEditor } from './PaintEditor';
import { ShadowEditor } from './ShadowEditor';

interface LineStyleEditorProps {
  value: LineStyle;
  onChange(patch: Partial<LineStyle>, mergeKey: string): void;
}

/** Edge line: width, dash (solid / dashed / dotted / custom pattern), dash offset, cap, join, opacity, shadow, paint (solid / gradient / along-path gradient). */
export function LineStyleEditor({ value, onChange }: LineStyleEditorProps) {
  return (
    <>
      <Field label="Width">
        <NumberInput value={value.width} min={0} step={0.5} onChange={(width) => onChange({ width }, 'line.width')} />
      </Field>
      <Field label="Color">
        <PaintEditor value={value.paint} allowAlongPath onChange={(paint) => onChange({ paint }, 'line.paint')} />
      </Field>
      <Field label="Dash">
        <DashEditor value={value.dash} onChange={(dash) => onChange({ dash }, 'line.dash')} />
      </Field>
      {value.dash !== 'solid' && (
        <Field label="Dash offset">
          <NumberInput value={value.dashOffset} onChange={(dashOffset) => onChange({ dashOffset }, 'line.dashOffset')} />
        </Field>
      )}
      <Field label="Ends">
        <Select
          value={value.cap}
          options={[
            { value: 'butt', label: 'Flat' },
            { value: 'round', label: 'Round' },
            { value: 'square', label: 'Square' },
          ]}
          onChange={(cap) => onChange({ cap }, 'line.cap')}
        />
      </Field>
      <Field label="Corners">
        <Select
          value={value.join}
          options={[
            { value: 'miter', label: 'Sharp' },
            { value: 'round', label: 'Round' },
            { value: 'bevel', label: 'Bevel' },
          ]}
          onChange={(join) => onChange({ join }, 'line.join')}
        />
      </Field>
      <Field label="Opacity">
        <NumberInput value={value.opacity} min={0} max={1} step={0.1} onChange={(opacity) => onChange({ opacity }, 'line.opacity')} />
      </Field>
      <ShadowEditor value={value.shadow} onChange={(shadow) => onChange({ shadow: { ...value.shadow, ...shadow } }, 'line.shadow')} />
    </>
  );
}
