import { useState } from 'react';
import type { DataEntry, DataEntryKind } from '../../types';
import { Button } from '../common/Button';
import { Section } from '../common/Section';
import { Select } from '../common/Select';
import { DataEntryEditor } from './data/DataEntryEditor';
import { createDataEntry, ENTRY_KINDS, KIND_LABEL, uniqueName } from './data/createDataEntry';
import type { InspectorTabProps } from './selectionTypes';
import { useEdit } from './useEdit';
import { newId } from '../../utils/id';

/**
 * The object's ARRAY of data entries (values, key/value tables, scripts, triggers, inputs):
 * add, reorder, duplicate, delete and edit each. With several objects selected the entries are
 * not listed (they differ), but "add" gives every selected object a new entry.
 */
export function DataTab({ selection }: InspectorTabProps) {
  const edit = useEdit(selection);
  const [kind, setKind] = useState<DataEntryKind>('raw');
  const objects = [...selection.nodes, ...selection.edges];
  const owner = objects.length === 1 ? objects[0] : undefined;

  const add = (): void =>
    edit.each(`Add ${KIND_LABEL[kind].toLowerCase()}`, (object) => {
      object.data.push(createDataEntry(kind, object.data.map((e) => e.name)));
    });

  const change = (next: DataEntry, mergeKey?: string): void =>
    edit.each('Edit data', (object) => {
      const index = object.data.findIndex((e) => e.id === next.id);
      if (index >= 0) object.data[index] = next;
    }, mergeKey ? `data:${next.id}:${mergeKey}` : undefined);

  const move = (id: string, by: -1 | 1): void =>
    edit.each('Reorder data', (object) => {
      const index = object.data.findIndex((e) => e.id === id);
      const target = index + by;
      if (index < 0 || target < 0 || target >= object.data.length) return;
      [object.data[index], object.data[target]] = [object.data[target], object.data[index]];
    });

  const duplicate = (entry: DataEntry): void =>
    edit.each('Duplicate data', (object) => {
      const index = object.data.findIndex((e) => e.id === entry.id);
      if (index < 0) return;
      const copy = structuredClone(entry) as DataEntry;
      copy.id = newId('data-');
      copy.name = uniqueName(`${entry.name} copy`, object.data.map((e) => e.name));
      object.data.splice(index + 1, 0, copy);
    });

  const remove = (id: string): void =>
    edit.each('Delete data', (object) => {
      object.data = object.data.filter((e) => e.id !== id);
    });

  return (
    <div className="hg-data-tab">
      <div className="hg-row hg-data-tab__add">
        <Select value={kind} options={ENTRY_KINDS} onChange={(next) => setKind(next as DataEntryKind)} />
        <Button variant="primary" onClick={add}>{owner ? 'Add' : `Add to all ${objects.length}`}</Button>
      </div>
      <p className="hg-hint">{ENTRY_KINDS.find((k) => k.value === kind)?.hint}</p>

      {!owner && <p className="hg-hint">Select a single node or edge to see and edit its data entries.</p>}
      {owner && owner.data.length === 0 && <p className="hg-empty">No data yet.</p>}
      {owner?.data.map((entry, index) => (
        <Section
          key={entry.id}
          title={`${entry.name} · ${KIND_LABEL[entry.kind].toLowerCase()}`}
          defaultOpen={owner.data.length <= 4}
          action={
            <span className="hg-row hg-row--tight">
              <Button variant="ghost" title="Move up" disabled={index === 0} onClick={() => move(entry.id, -1)}>↑</Button>
              <Button variant="ghost" title="Move down" disabled={index === owner.data.length - 1} onClick={() => move(entry.id, 1)}>↓</Button>
              <Button variant="ghost" title="Duplicate" onClick={() => duplicate(entry)}>⧉</Button>
              <Button variant="danger" title="Delete" onClick={() => remove(entry.id)}>×</Button>
            </span>
          }
        >
          <DataEntryEditor entry={entry} owner={owner} siblings={owner.data} onChange={change} />
        </Section>
      ))}
    </div>
  );
}
