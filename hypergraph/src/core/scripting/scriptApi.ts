import type {
  AnimatableProperty,
  DataEntry,
  DeepPartial,
  GraphEdge,
  GraphNode,
  GraphObject,
  Id,
  JsonValue,
  MutationMeta,
  ObjectRef,
  Project,
  ProjectRecipe,
  ProjectSettings,
  ScriptApi,
  TriggerEvent,
} from '../../types';
import { cloneData, isPlainObject, mergeInto } from '../../utils/deepMerge';
import { isAnimatableProperty } from '../animation/interpolators';
import { newId } from '../../utils/id';
import { createEdge as newEdge, createNode as newNode } from '../model/factories';
import * as mutations from '../model/mutations';
import { findByTag as findByTagInView, findObjectById, getView, own } from '../model/queries';
import { getAdjacentObjects } from '../triggers/triggerResolver';
import { applyWfcAction, WFC_ACTIONS, WfcBoardError } from '../wfc/board';
import { ScriptError } from './scriptSandbox';

/** Dependencies injected by the app (see store/engines.ts) so this module stays UI-free. */
export interface ScriptApiDeps {
  getProject(): Project;
  /** Mutates the ACTIVE target: real project in edit mode, sandbox in view mode. */
  mutate(label: string, recipe: ProjectRecipe, meta: MutationMeta): void;
  playAnimation(objectId: Id, animationId: Id): void;
  stopAnimation(objectId: Id, animationId?: Id): void;
  setAnimatedProperty(objectId: Id, property: string, value: unknown): void;
  emit(parent: TriggerEvent, name: string, scope: 'global' | 'self' | 'adjacent', self: ObjectRef, payload?: JsonValue): void;
  enterSubgraph(ref: ObjectRef): void;
  exitSubgraph(): void;
  log(...args: unknown[]): void;
}

const META: MutationMeta = { source: 'script' };
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

type DataKind = 'raw' | 'keyValue' | 'input';
const isDataEntry = (entry: DataEntry): entry is Extract<DataEntry, { kind: DataKind }> =>
  entry.kind === 'raw' || entry.kind === 'keyValue' || entry.kind === 'input';

/** Copies a value into plain JSON (what the project file can hold); rejects functions, cycles, undefined. */
function toJson(value: unknown, what: string): JsonValue {
  if (value === undefined) throw new ScriptError(`${what} must be a JSON value, got undefined`);
  try {
    const text = JSON.stringify(value);
    if (text === undefined) throw new Error('not serializable');
    return JSON.parse(text) as JsonValue;
  } catch {
    throw new ScriptError(`${what} must be JSON-serializable (no functions or circular references)`);
  }
}

function inferValueType(value: JsonValue): 'text' | 'number' | 'boolean' | 'json' {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'json';
}

function requireId(id: unknown, what = 'id'): Id {
  if (typeof id !== 'string' || id === '') throw new ScriptError(`${what} must be a non-empty string`);
  return id;
}

function requirePlain(value: unknown, what: string): Record<string, unknown> {
  if (!isPlainObject(value)) throw new ScriptError(`${what} must be a plain object`);
  return value;
}

function requireSafeKey(key: string): string {
  if (key === '' || FORBIDDEN_KEYS.has(key)) throw new ScriptError(`Invalid key: "${key}"`);
  return key;
}

function finiteVec(value: unknown, fallback: { x: number; y: number }): { x: number; y: number } {
  if (value === undefined) return fallback;
  const v = value as { x?: unknown; y?: unknown };
  const x = v.x === undefined ? fallback.x : v.x;
  const y = v.y === undefined ? fallback.y : v.y;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new ScriptError('position must be { x, y } with finite numbers');
  }
  return { x, y };
}

/** The basic shape every stored object must keep; scripts hand us arbitrary data. */
function assertObjectShape(object: GraphObject): void {
  const ok =
    typeof object.name === 'string' &&
    Array.isArray(object.tags) &&
    object.tags.every((t) => typeof t === 'string') &&
    Array.isArray(object.data) &&
    Array.isArray(object.buttons) &&
    isPlainObject(object.appearance) &&
    typeof object.hidden === 'boolean' &&
    typeof object.locked === 'boolean';
  if (!ok) throw new ScriptError(`Invalid ${object.kind}: name must be a string, tags/data/buttons arrays, appearance an object, hidden/locked booleans`);
}

/**
 * Builds the `api` object handed to one script run. Every write is routed through
 * deps.mutate with source 'script' so it is undoable (edit mode) or sandboxed (view mode).
 *
 * Rules that keep scripts predictable:
 *  - Reads return COPIES; scripts can never change live project data by accident.
 *  - Ids are project-unique, so reads and edits by id work anywhere in the project. New objects are
 *    created in the view the event was raised in, and an edge needs both endpoints in that view.
 *  - Data (`getData` / `setData`) belongs to the object that owns the script (`api.self`).
 *  - Misuse (unknown id, locked or portal object, malformed value) throws a ScriptError.
 */
export function createScriptApi(
  deps: ScriptApiDeps,
  self: ObjectRef,
  event: TriggerEvent,
  args: Record<string, JsonValue>,
): ScriptApi {
  const viewId = event.viewId;

  const locate = (id: unknown, kind?: 'node' | 'edge'): { object: GraphObject; viewId: Id } => {
    const found = findObjectById(deps.getProject(), requireId(id));
    if (!found) throw new ScriptError(`No node or edge with id "${String(id)}"`);
    if (kind && found.object.kind !== kind) throw new ScriptError(`"${String(id)}" is ${found.object.kind === 'node' ? 'a node' : 'an edge'}, not ${kind === 'node' ? 'a node' : 'an edge'}`);
    return found;
  };

  const refOf = (id: Id | undefined): ObjectRef => {
    const found = locate(id ?? self.id);
    return { kind: found.object.kind, id: found.object.id };
  };

  const adjacent = (id: Id | undefined, kind: 'node' | 'edge'): GraphObject[] => {
    const ref = refOf(id);
    const { viewId: where } = locate(ref.id);
    return getAdjacentObjects(deps.getProject(), where, ref).filter((o) => o.kind === kind).map((o) => cloneData(o));
  };

  const currentView = () => {
    const view = getView(deps.getProject(), viewId);
    if (!view) throw new ScriptError(`The view ${viewId} no longer exists`);
    return view;
  };

  const findDataEntry = (object: GraphObject, name: string) => object.data.find((e) => isDataEntry(e) && e.name === name) as
    | Extract<DataEntry, { kind: DataKind }>
    | undefined;

  const api: ScriptApi = {
    self: Object.freeze({ ...self }),
    event: Object.freeze(cloneData(event)),
    args,

    /* ---------------------------------------------------------- reading */

    getNode(id) {
      const found = findObjectById(deps.getProject(), requireId(id));
      return found && found.object.kind === 'node' ? cloneData(found.object) : undefined;
    },

    getEdge(id) {
      const found = findObjectById(deps.getProject(), requireId(id));
      return found && found.object.kind === 'edge' ? cloneData(found.object) : undefined;
    },

    getAdjacentNodes: (id) => adjacent(id, 'node') as GraphNode[],
    getAdjacentEdges: (id) => adjacent(id, 'edge') as GraphEdge[],

    findByTag: (tag) => findByTagInView(currentView(), String(tag)).map((o) => cloneData(o)) as Array<GraphNode | GraphEdge>,

    getData(entryName, key) {
      const found = findObjectById(deps.getProject(), self.id);
      const entry = found ? findDataEntry(found.object, entryName) : undefined;
      if (!entry) return undefined;
      if (entry.kind === 'keyValue') {
        if (key === undefined) return cloneData(entry.pairs);
        return own(entry.pairs, key) === undefined ? undefined : cloneData(entry.pairs[key]);
      }
      return cloneData(entry.value);
    },

    /* ----------------------------------------------------- writing data */

    setData(entryName, value, key) {
      if (typeof entryName !== 'string' || entryName === '') throw new ScriptError('entryName must be a non-empty string');
      const json = toJson(value, 'value');
      if (key !== undefined) requireSafeKey(key);
      const { viewId: where } = locate(self.id);

      deps.mutate(
        `Script: set data "${entryName}"`,
        (draft) => {
          const view = own(draft.views, where);
          const owner = view && (self.kind === 'node' ? own(view.nodes, self.id) : own(view.edges, self.id));
          if (!owner) throw new ScriptError('The object that owns this script no longer exists');
          const entry = owner.data.find((e) => isDataEntry(e as DataEntry) && e.name === entryName) as Extract<DataEntry, { kind: DataKind }> | undefined;

          if (!entry) {
            owner.data.push(
              key === undefined
                ? { id: newId('data_'), kind: 'raw', name: entryName, valueType: inferValueType(json), value: json }
                : { id: newId('data_'), kind: 'keyValue', name: entryName, pairs: { [key]: json } },
            );
            return;
          }

          if (entry.kind === 'keyValue') {
            if (key !== undefined) entry.pairs[key] = json;
            else if (isPlainObject(json)) entry.pairs = json as Record<string, JsonValue>;
            else throw new ScriptError(`"${entryName}" holds key/value pairs: pass a key, or an object as the value`);
            return;
          }
          if (key !== undefined) throw new ScriptError(`"${entryName}" is a single value, not key/value pairs: call setData without a key`);
          entry.value = json;
          if (entry.kind === 'raw' && entry.valueType !== 'binary') entry.valueType = inferValueType(json);
        },
        META,
      );
    },

    /* ------------------------------------------------------ graph edits */

    createNode(partial) {
      currentView(); // the event's view must still exist
      const input = partial === undefined ? {} : requirePlain(partial, 'partial');
      const { id: _id, kind: _kind, subgraph: _subgraph, portal: _portal, position, ...rest } = input;
      const node = newNode(finiteVec(position, { x: 0, y: 0 }));
      mergeInto(node as unknown as Record<string, unknown>, rest);
      assertObjectShape(node);
      deps.mutate('Script: create node', (draft) => mutations.addNode(draft, viewId, node), META);
      return node.id;
    },

    createEdge(partial) {
      const view = currentView();
      const input = requirePlain(partial, 'partial');
      const { id: _id, kind: _kind, subgraph: _subgraph, tail, head, position, ...rest } = input;
      const tailNode = own(view.nodes, requireId(tail, 'tail'));
      const headNode = own(view.nodes, requireId(head, 'head'));
      if (!tailNode) throw new ScriptError(`Tail node "${String(tail)}" is not in this view`);
      if (!headNode) throw new ScriptError(`Head node "${String(head)}" is not in this view`);
      const middle = { x: (tailNode.position.x + headNode.position.x) / 2, y: (tailNode.position.y + headNode.position.y) / 2 };
      const edge = newEdge(tailNode.id, headNode.id, finiteVec(position, middle));
      mergeInto(edge as unknown as Record<string, unknown>, rest);
      assertObjectShape(edge);
      deps.mutate('Script: create edge', (draft) => mutations.addEdge(draft, viewId, edge), META);
      return edge.id;
    },

    updateNode(id, patch) {
      const found = locate(id, 'node');
      const changes = requirePlain(patch, 'patch') as DeepPartial<GraphNode>;
      deps.mutate('Script: update node', (draft) => mutations.updateNode(draft, found.viewId, id, changes), META);
    },

    updateEdge(id, patch) {
      const found = locate(id, 'edge');
      const changes = requirePlain(patch, 'patch') as DeepPartial<GraphEdge>;
      deps.mutate('Script: update edge', (draft) => mutations.updateEdge(draft, found.viewId, id, changes), META);
    },

    deleteNode(id) {
      const found = locate(id, 'node');
      deps.mutate(
        'Script: delete node',
        (draft) => {
          if (!mutations.removeNode(draft, found.viewId, id)) throw new ScriptError(`Node "${id}" cannot be deleted (it is locked or a portal)`);
        },
        META,
      );
    },

    deleteEdge(id) {
      const found = locate(id, 'edge');
      deps.mutate(
        'Script: delete edge',
        (draft) => {
          if (!mutations.removeEdge(draft, found.viewId, id)) throw new ScriptError(`Edge "${id}" cannot be deleted (it is locked)`);
        },
        META,
      );
    },

    /* ------------------------------------------- appearance + animation */

    setAppearance(id, patch) {
      const found = locate(id);
      const appearance = requirePlain(patch, 'patch');
      if (found.object.kind === 'node') {
        deps.mutate('Script: set appearance', (draft) => mutations.updateNode(draft, found.viewId, id, { appearance } as DeepPartial<GraphNode>), META);
      } else {
        deps.mutate('Script: set appearance', (draft) => mutations.updateEdge(draft, found.viewId, id, { appearance } as DeepPartial<GraphEdge>), META);
      }
    },

    playAnimation(id, animationId) {
      locate(id);
      deps.playAnimation(id, requireId(animationId, 'animationId'));
    },

    stopAnimation(id, animationId) {
      locate(id);
      deps.stopAnimation(id, animationId === undefined ? undefined : requireId(animationId, 'animationId'));
    },

    setAnimatedProperty(id, property: AnimatableProperty, value) {
      locate(id);
      if (typeof property !== 'string' || !isAnimatableProperty(property)) {
        throw new ScriptError(`"${String(property)}" is not an animatable property`);
      }
      deps.setAnimatedProperty(id, property, value);
    },

    /* ------------------------------------ settings, triggers, navigation */

    setGlobalSetting<K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]) {
      const settings = deps.getProject().settings as unknown as Record<string, unknown>;
      const name = String(key);
      if (!Object.hasOwn(settings, name)) throw new ScriptError(`Unknown setting "${name}"`);
      const current = settings[name];
      const json = toJson(value, `Setting "${name}"`);
      const sameType = Array.isArray(current)
        ? Array.isArray(json)
        : isPlainObject(current)
          ? isPlainObject(json)
          : typeof current === typeof json && (typeof json !== 'number' || Number.isFinite(json));
      if (!sameType) throw new ScriptError(`Setting "${name}" expects a ${Array.isArray(current) ? 'list' : typeof current}`);

      deps.mutate(
        `Script: set ${name}`,
        (draft) => {
          const target = draft.settings as unknown as Record<string, unknown>;
          if (isPlainObject(current) && isPlainObject(json)) mergeInto(target[name] as Record<string, unknown>, json);
          else target[name] = json;
        },
        META,
      );
    },

    emit(name, options) {
      if (typeof name !== 'string' || name === '') throw new ScriptError('Event name must be a non-empty string');
      const scope = options?.scope ?? 'global';
      if (scope !== 'global' && scope !== 'self' && scope !== 'adjacent') throw new ScriptError(`Unknown emit scope "${String(scope)}"`);
      const payload = options?.payload === undefined ? undefined : toJson(options.payload, 'payload');
      deps.emit(event, name, scope, self, payload);
    },

    enterSubgraph(id) {
      const found = locate(id ?? self.id);
      if (!found.object.subgraph) throw new ScriptError(`"${found.object.name}" has no subgraph to enter`);
      deps.enterSubgraph({ kind: found.object.kind, id: found.object.id });
    },

    exitSubgraph: () => deps.exitSubgraph(),

    wfc(action) {
      if (!WFC_ACTIONS.includes(action)) throw new ScriptError(`wfc() needs one of: ${WFC_ACTIONS.join(', ')}`);
      const { viewId: where } = locate(self.id);
      try {
        deps.mutate(`WFC ${action}`, (draft) => applyWfcAction(draft.views[where], self.id, action, Math.random), META);
      } catch (error) {
        if (error instanceof WfcBoardError) throw new ScriptError(error.message);
        throw error;
      }
    },

    log: (...logArgs) => deps.log(...logArgs),
  };

  return api;
}
