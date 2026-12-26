import type { InputDataEntry, JsonValue } from '../../../types';
import { Checkbox } from '../../common/Checkbox';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import type { EntryEditorProps } from './entryProps';
import { formatLoose, parseLoose } from './jsonText';

type InputType = InputDataEntry['inputType'];

const TYPES: Array<{ value: InputType; label: string }> = [
  { value: 'number', label: 'Number' },
  { value: 'text', label: 'Text' },
  { value: 'boolean', label: 'True / false' },
  { value: 'select', label: 'Choice from a list' },
];

const defaultFor = (type: InputType, options: JsonValue[] | undefined): JsonValue =>
  type === 'number' ? 0 : type === 'boolean' ? false : type === 'select' ? (options?.[0] ?? '') : '';

export function InputEntryEditor({ entry, onChange }: EntryEditorProps<InputDataEntry>) {
  const set = (patch: Partial<InputDataEntry>, key?: string): void => onChange({ ...entry, ...patch }, key);
  const options = entry.options ?? [];

  return (
    <>
      <Field label="Kind">
        <Select
          value={entry.inputType}
          options={TYPES}
          onChange={(inputType) => {
            const { min: _min, max: _max, options: _options, ...rest } = entry;
            const next: InputDataEntry = { ...rest, inputType, value: defaultFor(inputType, inputType === 'select' ? ['a', 'b'] : undefined) };
            if (inputType === 'select') next.options = ['a', 'b'];
            onChange(next);
          }}
        />
      </Field>
      {entry.inputType === 'select' && (
        <Field label="Choices">
          <TextInput
            value={options.map(formatLoose).join(', ')}
            placeholder="comma separated"
            onCommit={(text) => {
              const next = text.split(',').map((part) => part.trim()).filter(Boolean).map(parseLoose);
              set({ options: next, value: next.some((o) => JSON.stringify(o) === JSON.stringify(entry.value)) ? entry.value : (next[0] ?? '') });
            }}
          />
        </Field>
      )}
      {entry.inputType === 'number' && (
        <Field label="Range">
          <span className="hg-row">
            <NumberInput value={entry.min ?? 0} onChange={(min) => set({ min })} placeholder="min" />
            <NumberInput value={entry.max ?? 100} onChange={(max) => set({ max })} placeholder="max" />
          </span>
        </Field>
      )}
      <Field label="Value">
        {entry.inputType === 'number' && (
          <NumberInput value={typeof entry.value === 'number' ? entry.value : 0} min={entry.min} max={entry.max} onChange={(value) => set({ value }, 'value')} />
        )}
        {entry.inputType === 'text' && <TextInput value={typeof entry.value === 'string' ? entry.value : ''} onCommit={(value) => set({ value })} />}
        {entry.inputType === 'boolean' && <Checkbox checked={entry.value === true} onChange={(value) => set({ value })} />}
        {entry.inputType === 'select' && (
          <Select
            value={String(options.findIndex((o) => JSON.stringify(o) === JSON.stringify(entry.value)))}
            options={options.map((o, i) => ({ value: String(i), label: formatLoose(o) }))}
            onChange={(index) => set({ value: options[Number(index)] ?? '' })}
          />
        )}
      </Field>
    </>
  );
}
