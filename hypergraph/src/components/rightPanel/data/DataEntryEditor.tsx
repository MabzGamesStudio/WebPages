import type { DataEntry } from '../../../types';
import { Field } from '../../common/Field';
import { TextInput } from '../../common/TextInput';
import { InputEntryEditor } from './InputEntryEditor';
import { KeyValueEntryEditor } from './KeyValueEntryEditor';
import { RawEntryEditor } from './RawEntryEditor';
import { ScriptEntryEditor } from './ScriptEntryEditor';
import { TriggerBindingEditor } from './TriggerBindingEditor';
import type { EntryEditorProps } from './entryProps';

/**
 * One data entry: its name (what templates and scripts call it by) and note, then the editor for
 * its kind: value, key/value table, script (code + params + Run now), trigger or input.
 */
export function DataEntryEditor({ entry, owner, onChange, siblings }: EntryEditorProps<DataEntry> & { siblings: readonly DataEntry[] }) {
  const duplicate = siblings.some((other) => other.id !== entry.id && other.name === entry.name);
  const common = { owner, onChange: onChange as (next: never, mergeKey?: string) => void };

  return (
    <div className="hg-data-entry">
      <Field label="Name">
        <TextInput value={entry.name} onCommit={(name) => name.trim() && onChange({ ...entry, name: name.trim() })} />
      </Field>
      {duplicate && <p className="hg-hint hg-hint--warn">Another entry has this name, so scripts and templates may pick the wrong one.</p>}
      <Field label="Note">
        <TextInput value={entry.description ?? ''} placeholder="optional" onCommit={(text) => onChange({ ...entry, description: text.trim() === '' ? undefined : text })} />
      </Field>
      {entry.kind === 'raw' && <RawEntryEditor entry={entry} {...common} />}
      {entry.kind === 'keyValue' && <KeyValueEntryEditor entry={entry} {...common} />}
      {entry.kind === 'script' && <ScriptEntryEditor entry={entry} {...common} />}
      {entry.kind === 'input' && <InputEntryEditor entry={entry} {...common} />}
      {entry.kind === 'trigger' && <TriggerBindingEditor owner={owner} binding={entry.binding} onChange={(binding) => onChange({ ...entry, binding })} />}
    </div>
  );
}
