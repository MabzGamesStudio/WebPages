import type { PresetConfig, PresetDefinition } from '../../types';
import { Checkbox } from '../common/Checkbox';
import { Field } from '../common/Field';
import { FilePickerField } from './FilePickerField';
import { NumberInput } from '../common/NumberInput';
import { Select } from '../common/Select';
import { TextInput } from '../common/TextInput';

interface PresetConfigFormProps {
  preset: PresetDefinition;
  config: PresetConfig;
  onChange(config: PresetConfig): void;
}

/** One input per `preset.fields` entry (number / boolean / text / choice / file), so a new preset needs no UI code. */
export function PresetConfigForm({ preset, config, onChange }: PresetConfigFormProps) {
  const set = (key: string, value: number | boolean | string): void => onChange({ ...config, [key]: value });

  return (
    <form className="hg-preset-form" onSubmit={(e) => e.preventDefault()}>
      {preset.fields.map((field) => {
        const current = config[field.key] ?? field.default;
        return (
          <Field key={field.key} label={field.label} group={field.type === 'file'}>
            {field.type === 'number' && (
              <NumberInput value={Number(current)} min={field.min} max={field.max} step={field.step} onChange={(n) => set(field.key, n)} />
            )}
            {field.type === 'boolean' && <Checkbox checked={current === true} onChange={(on) => set(field.key, on)} />}
            {field.type === 'string' && <TextInput value={String(current)} onCommit={(text) => set(field.key, text)} />}
            {field.type === 'select' && <Select value={String(current)} options={field.options} onChange={(value) => set(field.key, value)} />}
            {field.type === 'file' && <FilePickerField source={field.source} value={String(current)} onChange={(value) => set(field.key, value)} />}
          </Field>
        );
      })}
    </form>
  );
}
