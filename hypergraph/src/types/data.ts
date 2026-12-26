import type { Id, JsonValue } from './common';
import type { TriggerBinding } from './trigger';

/**
 * Every node/edge owns an ARRAY of heterogeneous data entries, e.g.
 * several triggers + a key/value dict + some raw data + a script.
 */
interface DataEntryBase {
  /** Unique within the owning object. (Only view, node and edge ids are project-wide unique.) */
  id: Id;
  /** Human label; also used by templates and scripts: {{data.<name>.<key>}} / api.getData(name). */
  name: string;
  description?: string;
}

export type RawValueType = 'text' | 'number' | 'boolean' | 'json' | 'binary';

export interface RawDataEntry extends DataEntryBase {
  kind: 'raw';
  valueType: RawValueType;
  /** For 'binary' this is a base64 string and mimeType should be set. */
  value: JsonValue;
  mimeType?: string;
}

export interface KeyValueDataEntry extends DataEntryBase {
  kind: 'keyValue';
  pairs: Record<string, JsonValue>;
}

export interface ScriptParam {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'json';
  default?: JsonValue;
}

/** A named function. Body runs as `(api: ScriptApi, args) => void`. See core/scripting. */
export interface ScriptDataEntry extends DataEntryBase {
  kind: 'script';
  language: 'javascript';
  source: string;
  params: ScriptParam[];
}

/** A trigger binding stored as data, so an object can hold many of them. */
export interface TriggerDataEntry extends DataEntryBase {
  kind: 'trigger';
  binding: TriggerBinding;
}

/** A named input that scripts / buttons can read and change. */
export interface InputDataEntry extends DataEntryBase {
  kind: 'input';
  inputType: 'number' | 'text' | 'boolean' | 'select';
  value: JsonValue;
  options?: JsonValue[];
  min?: number;
  max?: number;
}

export type DataEntry =
  | RawDataEntry
  | KeyValueDataEntry
  | ScriptDataEntry
  | TriggerDataEntry
  | InputDataEntry;

export type DataEntryKind = DataEntry['kind'];
