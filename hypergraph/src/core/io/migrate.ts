import type { Project } from '../../types';
import { cloneData, deepMerge, isPlainObject } from '../../utils/deepMerge';
import { newId } from '../../utils/id';
import { createDefaultSettings } from '../appearance/defaults';
import { CURRENT_SCHEMA_VERSION, createEmptyRegistry, createGraphView } from '../model/factories';
import { ProjectFileError } from './errors';
import { explainShapeProblems } from './schema';

/**
 * Loading an untrusted file, step by step (all of it pure):
 *   1. version check      (not an object / newer than this editor -> readable error)
 *   2. migrations         (raw JSON of version n -> n+1 -> ... -> CURRENT_SCHEMA_VERSION)
 *   3. hydrate defaults   (fills what a hand- or AI-written file may leave out)
 *   4. shape check        (core/io/schema.ts; throws ProjectFileError with the detail lines)
 * Cross-reference repair (dangling edges, subgraph cycles...) happens afterwards in serialize.ts.
 */

/**
 * Upgrades RAW json of one version to the next. A step may mutate and return its argument (it is
 * a private copy) and must not touch `schemaVersion`: the runner sets it after each step.
 */
export type Migration = (project: Record<string, unknown>) => Record<string, unknown>;

/**
 * `MIGRATIONS[n]` upgrades schema n to n + 1. Add an entry here (and bump CURRENT_SCHEMA_VERSION in
 * core/model/factories.ts) whenever the persisted shape changes. Empty while version 1 is current.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export interface MigrationResult {
  project: Project;
  /** The version the file had, or null when it was already current (or had none). */
  migratedFrom: number | null;
}

/* ----------------------------------------------------------- hydrate defaults */

function fillMissing(target: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(defaults)) {
    if (!Object.hasOwn(target, key)) target[key] = cloneData(value);
  }
}

const OBJECT_DEFAULTS = {
  tags: [],
  subgraph: null,
  position: { x: 0, y: 0 },
  data: [],
  buttons: [],
  info: null,
  locked: false,
  hidden: false,
  appearance: {},
};

const NODE_DEFAULTS = { ...OBJECT_DEFAULTS, kind: 'node', name: 'Node', portal: null };
const EDGE_DEFAULTS = {
  ...OBJECT_DEFAULTS,
  kind: 'edge',
  name: 'Edge',
  geometry: { kind: 'straight' },
  badgePlacement: 'auto',
};

const REGISTRY_KINDS = ['tag', 'color', 'gradient', 'font', 'image', 'dataKey'] as const;

function hydrateObjects(records: unknown, defaults: Record<string, unknown>): void {
  if (!isPlainObject(records)) return;
  for (const [key, object] of Object.entries(records)) {
    if (!isPlainObject(object)) continue;
    if (!Object.hasOwn(object, 'id')) object.id = key;
    fillMissing(object, defaults);
  }
}

/**
 * Fills what a hand- or AI-written file may leave out, so it does not have to spell out every
 * default: project name / id / timestamps, a missing settings block or registry, view and object
 * fields. Values that ARE present are never changed (wrong types stay and fail the shape check).
 * Mutates `data` (the caller owns it).
 */
export function hydrateDefaults(data: Record<string, unknown>): Record<string, unknown> {
  const now = new Date().toISOString();
  fillMissing(data, { id: newId('proj_'), name: 'Untitled hypergraph', createdAt: now, updatedAt: now });

  data.settings = isPlainObject(data.settings) ? deepMerge(createDefaultSettings(), data.settings) : (data.settings ?? createDefaultSettings());

  if (data.registry === undefined) data.registry = createEmptyRegistry();
  if (isPlainObject(data.registry)) {
    for (const kind of REGISTRY_KINDS) {
      if (!Object.hasOwn(data.registry, kind)) data.registry[kind] = {};
      const bucket = data.registry[kind];
      if (!isPlainObject(bucket)) continue;
      for (const [key, entry] of Object.entries(bucket)) {
        if (isPlainObject(entry)) fillMissing(entry, { key, kind, usageCount: 0, pinned: false });
      }
    }
  }

  if (data.views === undefined) {
    const root = createGraphView('Root');
    data.views = { [root.id]: root }; // (rootViewId defaults to the first view just below)
  }
  if (isPlainObject(data.views)) {
    for (const [key, view] of Object.entries(data.views)) {
      if (!isPlainObject(view)) continue;
      fillMissing(view, { id: key, name: 'View', nodes: {}, edges: {}, initialViewport: { x: 0, y: 0, zoom: 1 } });
      hydrateObjects(view.nodes, NODE_DEFAULTS);
      hydrateObjects(view.edges, EDGE_DEFAULTS);
      // Draw order of a file that has none: creation order, nodes below edges.
      if (!Object.hasOwn(view, 'zOrder') && isPlainObject(view.nodes) && isPlainObject(view.edges)) {
        view.zOrder = [...Object.keys(view.nodes), ...Object.keys(view.edges)];
      }
    }
    if (data.rootViewId === undefined) {
      const first = Object.keys(data.views)[0];
      if (first !== undefined) data.rootViewId = first;
    }
  }
  return data;
}

/* -------------------------------------------------------------------- migrate */

function fail(message: string, problems: string[] = []): never {
  throw new ProjectFileError(message, problems);
}

/**
 * The full pipeline with an injectable migration table (so the chaining can be tested while the
 * real table is empty). Never mutates `raw`.
 */
export function migrateProjectData(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  currentVersion: number = CURRENT_SCHEMA_VERSION,
): MigrationResult {
  if (!isPlainObject(raw)) fail('This file is not a hypergraph project (the top level must be a JSON object).');

  const found = raw.schemaVersion;
  if (found !== undefined && !(Number.isInteger(found) && (found as number) >= 1)) {
    fail('The project file has an invalid "schemaVersion" (it must be a whole number, 1 or higher).');
  }
  const fileVersion = (found as number | undefined) ?? currentVersion; // files written by hand often omit it
  if (fileVersion > currentVersion) {
    fail(`This project was saved by a newer version of the editor (schema ${fileVersion}; this editor understands up to ${currentVersion}). Update the editor to open it.`);
  }

  let data = cloneData(raw);
  for (let version = fileVersion; version < currentVersion; version += 1) {
    const step = Object.hasOwn(migrations, version) ? migrations[version] : undefined;
    if (!step) fail(`This project uses schema ${version}, which this editor can no longer upgrade (no migration to ${version + 1}).`);
    data = { ...step(data), schemaVersion: version + 1 };
  }
  data.schemaVersion = currentVersion;

  hydrateDefaults(data);

  const problems = explainShapeProblems(data);
  if (problems.length > 0) {
    fail(`The project file is not valid (${problems.length} problem${problems.length === 1 ? '' : 's'}). First: ${problems[0]}`, problems);
  }
  return { project: data as unknown as Project, migratedFrom: fileVersion < currentVersion ? fileVersion : null };
}

/** Upgrades a parsed project file to CURRENT_SCHEMA_VERSION and checks its shape. Throws ProjectFileError. */
export function migrateProject(raw: unknown): Project {
  return migrateProjectData(raw).project;
}
