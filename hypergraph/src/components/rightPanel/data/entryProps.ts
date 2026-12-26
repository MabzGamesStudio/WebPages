import type { DataEntry, GraphObject } from '../../../types';

/** What every kind of data-entry editor receives. */
export interface EntryEditorProps<E extends DataEntry> {
  entry: E;
  /** The object that owns the entry (scripts, buttons and animations it can refer to). */
  owner: GraphObject;
  /** `mergeKey` makes a burst of changes to one field a single undo step. */
  onChange(next: E, mergeKey?: string): void;
}
