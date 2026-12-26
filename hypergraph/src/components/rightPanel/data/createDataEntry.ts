import type { DataEntry, DataEntryKind } from '../../../types';
import { newId } from '../../../utils/id';

export const ENTRY_KINDS: Array<{ value: DataEntryKind; label: string; hint: string }> = [
  { value: 'raw', label: 'Value', hint: 'One text, number, true/false, JSON or file' },
  { value: 'keyValue', label: 'Key / value pairs', hint: 'A small dictionary' },
  { value: 'script', label: 'Script', hint: 'A JavaScript function triggers can run' },
  { value: 'trigger', label: 'Trigger', hint: 'When something happens, do something' },
  { value: 'input', label: 'Input', hint: 'A named value scripts and buttons can read and change' },
];

export const KIND_LABEL: Record<DataEntryKind, string> = Object.fromEntries(ENTRY_KINDS.map((k) => [k.value, k.label])) as Record<DataEntryKind, string>;

export const STARTER_SCRIPT = `// Runs as (api, args). api.self is { kind, id }: the object that owns this script.
api.log('Hello from', api.self.id);

// Examples:
// api.setAppearance(api.self.id, { fill: { kind: 'solid', color: '#e06c75' } });
// api.setData('counter', (api.getData('counter') ?? 0) + 1);
// api.emit('refresh', { scope: 'adjacent' });
`;

/** "base", "base 2", "base 3"… the first not in \`taken\`. */
export function uniqueName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`;
}

const BASE_NAME: Record<DataEntryKind, string> = { raw: 'value', keyValue: 'pairs', script: 'script', trigger: 'trigger', input: 'input' };

/** A new entry with sensible defaults and a name not yet used on the object. */
export function createDataEntry(kind: DataEntryKind, takenNames: readonly string[]): DataEntry {
  const base = { id: newId('data-'), name: uniqueName(BASE_NAME[kind], takenNames) };
  switch (kind) {
    case 'raw':
      return { ...base, kind, valueType: 'text', value: '' };
    case 'keyValue':
      return { ...base, kind, pairs: {} };
    case 'script':
      return { ...base, kind, language: 'javascript', source: STARTER_SCRIPT, params: [] };
    case 'trigger':
      return { ...base, kind, binding: { source: { kind: 'click' }, action: { kind: 'emit', event: 'event', scope: 'global' }, enabled: true } };
    case 'input':
      return { ...base, kind, inputType: 'number', value: 0 };
  }
}
