/** Longest text kept for one log line; the rest is cut so a script that logs a huge object cannot flood the console. */
export const MAX_LOG_LENGTH = 2000;

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  if (typeof value === 'function') return `[function${value.name ? ` ${value.name}` : ''}]`;
  if (typeof value === 'bigint') return `${value}n`;
  if (value instanceof Error) return value.message === '' ? value.name : `${value.name}: ${value.message}`;
  if (typeof value === 'number') return Number.isNaN(value) ? 'NaN' : String(value); // JSON would say null
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return typeof value === 'object' ? '[unprintable object]' : String(value); // circular structures, throwing toJSON
  }
}

/** What `api.log(...args)` prints: the arguments as text, joined by one space (strings as they are, everything else as JSON). */
export function formatLogArgs(args: readonly unknown[]): string {
  const text = args.map(formatValue).join(' ');
  return text.length > MAX_LOG_LENGTH ? `${text.slice(0, MAX_LOG_LENGTH)}… (${text.length - MAX_LOG_LENGTH} more characters)` : text;
}
