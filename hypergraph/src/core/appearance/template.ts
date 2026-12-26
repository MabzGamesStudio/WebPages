import type { DataEntry, GraphEdge, GraphNode } from '../../types';
import { isPlainObject } from '../../utils/deepMerge';

/**
 * Expands label templates such as "{{name}}", "{{id}}", "{{tags}}" and
 * "{{data.<entryName>.<key>}}" using the owning object's current data.
 * Unknown placeholders render as an empty string.
 *
 * Supported placeholders:
 *   {{name}} {{id}} {{kind}} {{tags}}            ("a, b")
 *   {{data.<entry>}}                            whole value (JSON for objects)
 *   {{data.<entry>.<key>[.<key>...]}}           key/value pair, or a path into a raw/input JSON value
 * Entry names and keys may themselves contain dots ("data.config.user.name" finds the key
 * "user.name" if there is one); the longest match wins. Only an object's OWN properties are read.
 */
export function renderLabelTemplate(template: string, object: GraphNode | GraphEdge): string {
  return template.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_match, expression: string) => stringify(evaluate(expression, object)));
}

function evaluate(expression: string, object: GraphNode | GraphEdge): unknown {
  switch (expression) {
    case 'name':
      return object.name;
    case 'id':
      return object.id;
    case 'kind':
      return object.kind;
    case 'tags':
      return object.tags.join(', ');
    default:
      break;
  }
  if (!expression.startsWith('data.')) return undefined;

  const segments = expression.slice('data.'.length).split('.');
  // Longest entry-name prefix first, so entry names containing dots still resolve.
  for (let end = segments.length; end >= 1; end -= 1) {
    const name = segments.slice(0, end).join('.');
    const entry = object.data.find((candidate) => candidate.name === name);
    if (entry) return walk(entryValue(entry), segments.slice(end));
  }
  return undefined;
}

/** The value a template can read from an entry; scripts, triggers and binary blobs expose nothing. */
function entryValue(entry: DataEntry): unknown {
  switch (entry.kind) {
    case 'keyValue':
      return entry.pairs;
    case 'raw':
      return entry.valueType === 'binary' ? undefined : entry.value;
    case 'input':
      return entry.value;
    default:
      return undefined;
  }
}

/** Follows `segments` through objects and arrays, preferring the longest key at every step. */
function walk(root: unknown, segments: string[]): unknown {
  let cursor = root;
  let index = 0;
  while (index < segments.length) {
    if (cursor === null || typeof cursor !== 'object') return undefined;
    let advanced = false;
    for (let end = segments.length; end > index; end -= 1) {
      const key = segments.slice(index, end).join('.');
      if (Array.isArray(cursor)) {
        if (/^\d+$/.test(key) && Number(key) < cursor.length) {
          cursor = cursor[Number(key)];
          advanced = true;
        }
      } else if (isPlainObject(cursor) && Object.hasOwn(cursor, key)) {
        cursor = cursor[key];
        advanced = true;
      }
      if (advanced) {
        index = end;
        break;
      }
    }
    if (!advanced) return undefined;
  }
  return cursor;
}

function stringify(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value) ?? '';
}
