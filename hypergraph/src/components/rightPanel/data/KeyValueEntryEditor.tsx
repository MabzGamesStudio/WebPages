import type { JsonValue, KeyValueDataEntry } from '../../../types';
import { notify } from '../../../store/notificationStore';
import { Button } from '../../common/Button';
import { TextInput } from '../../common/TextInput';
import type { EntryEditorProps } from './entryProps';
import { formatLoose, parseLoose } from './jsonText';
import { uniqueName } from './createDataEntry';

/**
 * Editable dictionary. A value is read as JSON when it is valid JSON (42, true, null, [1,2], "text")
 * and as plain text otherwise, so typing hello gives the text "hello" and typing 42 gives the number.
 */
export function KeyValueEntryEditor({ entry, onChange }: EntryEditorProps<KeyValueDataEntry>) {
  const rows = Object.entries(entry.pairs);
  const set = (pairs: Record<string, JsonValue>): void => onChange({ ...entry, pairs });

  const rename = (index: number, key: string): void => {
    const next = key.trim();
    if (next === '' || next === rows[index][0]) return;
    if (rows.some(([k], i) => i !== index && k === next)) return void notify.error(`There is already a key "${next}".`);
    set(Object.fromEntries(rows.map(([k, v], i) => (i === index ? [next, v] : [k, v]))));
  };

  return (
    <div className="hg-kv">
      {rows.length === 0 && <p className="hg-hint">No pairs yet.</p>}
      {rows.map(([key, value], index) => (
        <div className="hg-kv__row" key={index}>
          <TextInput value={key} placeholder="key" onCommit={(text) => rename(index, text)} />
          <TextInput value={formatLoose(value)} placeholder="value" onCommit={(text) => set(Object.fromEntries(rows.map(([k, v], i) => (i === index ? [k, parseLoose(text)] : [k, v]))))} />
          <Button variant="ghost" title="Remove pair" onClick={() => set(Object.fromEntries(rows.filter((_, i) => i !== index)))}>×</Button>
        </div>
      ))}
      <Button onClick={() => set({ ...entry.pairs, [uniqueName('key', Object.keys(entry.pairs))]: '' })}>+ Add pair</Button>
    </div>
  );
}
