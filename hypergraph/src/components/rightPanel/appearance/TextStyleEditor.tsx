import { useId } from 'react';
import type { TextStyle } from '../../../types';
import { listRegistryEntries } from '../../../core/registry/projectRegistry';
import { useActiveProject } from '../../../store/selectors';
import { Checkbox } from '../../common/Checkbox';
import { ColorInput } from '../../common/ColorInput';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { PairInput } from '../../common/PairInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';

interface TextStyleEditorProps {
  value: TextStyle;
  onChange(patch: Partial<TextStyle>): void;
}

const WEIGHTS = ['normal', 'bold', '300', '500', '600', '800'].map((w) => ({ value: w, label: w === 'normal' ? 'Regular' : w === 'bold' ? 'Bold' : w }));

/** Font family (with registry fonts), size, weight, italic, color, alignment, line height, wrap width, offset. */
export function TextStyleEditor({ value, onChange }: TextStyleEditorProps) {
  const listId = useId();
  const registry = useActiveProject().registry;
  const weight = String(value.fontWeight);

  return (
    <>
      <Field label="Font">
        <TextInput value={value.fontFamily} list={listId} onCommit={(fontFamily) => fontFamily.trim() && onChange({ fontFamily: fontFamily.trim() })} />
        <datalist id={listId}>
          {listRegistryEntries(registry, 'font').map((entry) => (
            <option key={entry.key} value={entry.key} />
          ))}
        </datalist>
      </Field>
      <Field label="Size">
        <NumberInput value={value.fontSize} min={1} onChange={(fontSize) => onChange({ fontSize })} />
      </Field>
      <Field label="Weight">
        <Select
          value={WEIGHTS.some((w) => w.value === weight) ? weight : 'normal'}
          options={WEIGHTS}
          onChange={(next) => onChange({ fontWeight: next === 'normal' || next === 'bold' ? next : Number(next) })}
        />
      </Field>
      <Field label="Italic">
        <Checkbox checked={value.italic} onChange={(italic) => onChange({ italic })} />
      </Field>
      <Field label="Color">
        <ColorInput value={value.color} onChange={(color) => onChange({ color })} />
      </Field>
      <Field label="Align">
        <span className="hg-row">
          <Select
            value={value.align}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
            onChange={(align) => onChange({ align })}
          />
          <Select
            value={value.verticalAlign}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'middle', label: 'Middle' },
              { value: 'bottom', label: 'Bottom' },
            ]}
            onChange={(verticalAlign) => onChange({ verticalAlign })}
          />
        </span>
      </Field>
      <Field label="Line height">
        <NumberInput value={value.lineHeight} min={0.5} max={4} step={0.1} onChange={(lineHeight) => onChange({ lineHeight })} />
      </Field>
      <Field label="Wrap">
        <span className="hg-row">
          <Checkbox checked={value.maxWidth !== null} onChange={(on) => onChange({ maxWidth: on ? 120 : null })} />
          {value.maxWidth !== null && <NumberInput value={value.maxWidth} min={10} unit="wide" onChange={(maxWidth) => onChange({ maxWidth })} />}
        </span>
      </Field>
      <Field label="Offset">
        <PairInput a={value.offset.x} b={value.offset.y} labels={['x', 'y']} onChange={(x, y) => onChange({ offset: { x, y } })} />
      </Field>
    </>
  );
}
