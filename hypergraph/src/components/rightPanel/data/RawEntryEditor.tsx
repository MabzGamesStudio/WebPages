import type { JsonValue, RawDataEntry, RawValueType } from '../../../types';
import { notify } from '../../../store/notificationStore';
import { Button } from '../../common/Button';
import { Checkbox } from '../../common/Checkbox';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import type { EntryEditorProps } from './entryProps';
import { formatJson, parseJson } from './jsonText';

const TYPES: Array<{ value: RawValueType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'True / false' },
  { value: 'json', label: 'JSON' },
  { value: 'binary', label: 'File (binary)' },
];

const MAX_BINARY_BYTES = 1024 * 1024;

/** The old value carried over to the new type where that makes sense, else a neutral default. */
function convert(value: JsonValue, to: RawValueType): JsonValue {
  switch (to) {
    case 'text':
      return typeof value === 'string' ? value : value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    case 'number': {
      const n = Number(value);
      return typeof value !== 'object' && value !== null && value !== '' && Number.isFinite(n) ? n : 0;
    }
    case 'boolean':
      return value === true || value === 'true';
    case 'json':
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null || typeof value === 'object' ? value : null;
    case 'binary':
      return '';
  }
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

/** Approximate decoded size of a base64 string, for display. */
const base64Bytes = (text: string): number => Math.floor((text.length * 3) / 4);

export function RawEntryEditor({ entry, onChange }: EntryEditorProps<RawDataEntry>) {
  const set = (patch: Partial<RawDataEntry>, key?: string): void => onChange({ ...entry, ...patch }, key);
  const value = entry.value;

  return (
    <>
      <Field label="Type">
        <Select
          value={entry.valueType}
          options={TYPES}
          onChange={(valueType) => {
            const { mimeType: _dropped, ...rest } = entry;
            onChange({ ...rest, valueType, value: convert(value, valueType) });
          }}
        />
      </Field>
      <Field label="Value" group={entry.valueType === 'binary'}>
        {entry.valueType === 'text' && <TextInput multiline value={typeof value === 'string' ? value : ''} onCommit={(text) => set({ value: text })} />}
        {entry.valueType === 'number' && <NumberInput value={typeof value === 'number' ? value : 0} onChange={(n) => set({ value: n }, 'value')} />}
        {entry.valueType === 'boolean' && <Checkbox checked={value === true} onChange={(b) => set({ value: b })} label={value === true ? 'True' : 'False'} />}
        {entry.valueType === 'json' && (
          <TextInput
            multiline
            monospace
            value={formatJson(value)}
            onCommit={(text) => {
              const parsed = parseJson(text);
              if (parsed.ok) set({ value: parsed.value });
              else notify.error(`That is not valid JSON: ${parsed.message}`);
            }}
          />
        )}
        {entry.valueType === 'binary' && (
          <span className="hg-stack">
            <span className="hg-hint">{typeof value === 'string' && value ? `${entry.mimeType ?? 'file'}, ${(base64Bytes(value) / 1024).toFixed(1)} KB` : 'No file'}</span>
            <label className="hg-button hg-button--default">
              Choose file…
              <input
                type="file"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (file.size > MAX_BINARY_BYTES) return void notify.error('That file is larger than 1 MB. Project files hold it inline, so keep it small.');
                  try {
                    set({ value: await toBase64(file), mimeType: file.type || 'application/octet-stream' });
                  } catch (error) {
                    notify.error(`Could not read the file: ${error instanceof Error ? error.message : String(error)}`);
                  }
                }}
              />
            </label>
            {typeof value === 'string' && value !== '' && <Button variant="ghost" onClick={() => set({ value: '' })}>Remove</Button>}
          </span>
        )}
      </Field>
    </>
  );
}
