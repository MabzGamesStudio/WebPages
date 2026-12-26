import type { JsonValue } from '../../../types';

export type ParsedJson = { ok: true; value: JsonValue } | { ok: false; message: string };

export function parseJson(text: string): ParsedJson {
  try {
    return { ok: true, value: JSON.parse(text) as JsonValue };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export const formatJson = (value: JsonValue): string => JSON.stringify(value, null, 2) ?? 'null';

/**
 * Short single-line text for a value in a table cell. Plain strings show as they are; a string that
 * would otherwise be read back as something else ("42", "true", "[1]") is quoted so it round-trips.
 */
export function formatLoose(value: JsonValue): string {
  if (typeof value !== 'string') return JSON.stringify(value) ?? 'null';
  const parsed = parseJson(value);
  return parsed.ok && typeof parsed.value !== 'string' ? JSON.stringify(value) : value;
}

/** What a person typed in a table cell: valid JSON (42, true, null, [1], "text") or else plain text. */
export function parseLoose(text: string): JsonValue {
  const parsed = parseJson(text.trim());
  return parsed.ok ? parsed.value : text;
}
