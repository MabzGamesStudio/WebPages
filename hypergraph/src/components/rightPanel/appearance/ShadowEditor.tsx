import type { ShadowStyle } from '../../../types';
import { Checkbox } from '../../common/Checkbox';
import { ColorInput } from '../../common/ColorInput';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { PairInput } from '../../common/PairInput';

interface ShadowEditorProps {
  value: ShadowStyle;
  onChange(patch: Partial<ShadowStyle>): void;
}

export function ShadowEditor({ value, onChange }: ShadowEditorProps) {
  return (
    <>
      <Field label="Shadow">
        <Checkbox checked={value.enabled} onChange={(enabled) => onChange({ enabled })} label="On" />
      </Field>
      {value.enabled && (
        <>
          <Field label="Color">
            <ColorInput value={value.color} onChange={(color) => onChange({ color })} />
          </Field>
          <Field label="Blur">
            <NumberInput value={value.blur} min={0} onChange={(blur) => onChange({ blur })} />
          </Field>
          <Field label="Offset">
            <PairInput a={value.offset.x} b={value.offset.y} labels={['x', 'y']} onChange={(x, y) => onChange({ offset: { x, y } })} />
          </Field>
        </>
      )}
    </>
  );
}
