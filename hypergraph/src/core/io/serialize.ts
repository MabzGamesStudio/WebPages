import { produce } from 'immer';
import type { Project } from '../../types';
import { repairProject, type ValidationIssue } from '../model/validation';
import { syncRegistry } from '../registry/projectRegistry';
import { ProjectFileError } from './errors';
import { migrateProjectData } from './migrate';

export interface SerializeOptions {
  /** 2-space indented with a trailing newline (default). false = one compact line. */
  pretty?: boolean;
}

const MAX_DEPTH = 200;

/** Path of the first NaN / Infinity in the data, or null. (JSON.stringify would silently write `null`.) */
function findNonFinite(value: unknown, path: string, depth = 0): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : path;
  if (typeof value !== 'object' || value === null) return null;
  if (depth > MAX_DEPTH) throw new ProjectFileError(`The project is nested too deeply to save (at ${path}).`);
  const entries: Array<[string | number, unknown]> = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
  for (const [key, child] of entries) {
    const hit = findNonFinite(child, typeof key === 'number' ? `${path}[${key}]` : path === '' ? key : `${path}.${key}`, depth + 1);
    if (hit !== null) return hit;
  }
  return null;
}

const MAX_PRETTY_LENGTH = 5_000_000;

/**
 * Project -> JSON text. Keys keep their insertion order on purpose: nodes and edges are stored in
 * creation order, which the trigger resolver relies on, so sorting keys would change behavior
 * after a reload. The project holds no runtime-only data (selection, viewport, animation state
 * live in stores), so nothing needs stripping.
 *
 * Throws ProjectFileError for NaN / Infinity, naming the field: JSON would turn them into `null`
 * and the saved file would no longer load.
 */
export function serializeProject(project: Project, options: SerializeOptions = {}): string {
  const bad = findNonFinite(project, '');
  if (bad !== null) throw new ProjectFileError(`Cannot save: "${bad}" is not a finite number.`);
  const compact = JSON.stringify(project);
  // indentation can more than double a big project, so only small files are laid out for reading
  if (options.pretty === false || compact.length > MAX_PRETTY_LENGTH) return compact;
  return `${JSON.stringify(project, null, 2)}\n`;
}

export interface LoadResult {
  project: Project;
  /** What was wrong with the file's structure and got repaired (empty for a healthy file). */
  issues: ValidationIssue[];
  /** Schema version the file was upgraded from, or null if it was current. */
  migratedFrom: number | null;
}

/**
 * Parse -> version check -> migrate -> hydrate defaults -> shape check -> repair -> registry resync.
 * Throws ProjectFileError (readable message) when the file cannot be used at all; structural
 * damage that can be repaired (dangling edges, duplicate ids, bad subgraph links...) is repaired
 * and reported in `issues` instead.
 */
export function loadProjectFromJson(json: string): LoadResult {
  const text = json.charCodeAt(0) === 0xfeff ? json.slice(1) : json; // editors on Windows add a BOM
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ProjectFileError(`The file is not valid JSON (${error instanceof Error ? error.message : String(error)}).`);
  }
  const migrated = migrateProjectData(parsed);
  const repaired = repairProject(migrated.project);
  const project = produce(repaired.project, (draft) => syncRegistry(draft));
  return { project, issues: repaired.issues, migratedFrom: migrated.migratedFrom };
}

/** Like loadProjectFromJson, for callers that do not need the report. */
export function deserializeProject(json: string): Project {
  return loadProjectFromJson(json).project;
}
