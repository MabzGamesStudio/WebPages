import type { AnimatableProperty } from './animation';
import type { DeepPartial, Id, JsonValue, ObjectRef } from './common';
import type { EdgeAppearance, NodeAppearance } from './appearance';
import type { GraphEdge, GraphNode } from './graph';
import type { ProjectSettings } from './project';
import type { TriggerEvent } from './trigger';

/**
 * The only surface user JavaScript can touch (passed as `api`).
 * All mutations go through the active mutator, so:
 *   - edit mode  => real, undoable edits to the project
 *   - view mode  => temporary edits on the session sandbox (discarded on exit)
 */
export interface ScriptApi {
  /** The object that owns the running script. */
  readonly self: ObjectRef;
  readonly event: TriggerEvent;
  readonly args: Record<string, JsonValue>;

  /* reading */
  getNode(id: Id): GraphNode | undefined;
  getEdge(id: Id): GraphEdge | undefined;
  getAdjacentNodes(id?: Id): GraphNode[];
  getAdjacentEdges(id?: Id): GraphEdge[];
  findByTag(tag: string): Array<GraphNode | GraphEdge>;
  getData(entryName: string, key?: string): JsonValue | undefined;

  /* writing data */
  setData(entryName: string, value: JsonValue, key?: string): void;

  /* graph edits */
  createNode(partial?: DeepPartial<GraphNode>): Id;
  createEdge(partial: DeepPartial<GraphEdge> & { tail: Id; head: Id }): Id;
  updateNode(id: Id, patch: DeepPartial<GraphNode>): void;
  updateEdge(id: Id, patch: DeepPartial<GraphEdge>): void;
  deleteNode(id: Id): void;
  deleteEdge(id: Id): void;

  /* appearance + animation */
  setAppearance(id: Id, patch: DeepPartial<NodeAppearance> | DeepPartial<EdgeAppearance>): void;
  playAnimation(id: Id, animationId: Id): void;
  stopAnimation(id: Id, animationId?: Id): void;
  setAnimatedProperty(id: Id, property: AnimatableProperty, value: unknown): void;

  /* settings, triggers, navigation */
  setGlobalSetting<K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]): void;
  /** Drives the Wave Function Collapse board the script's object belongs to (see core/wfc/board.ts). */
  wfc(action: 'collapse' | 'step' | 'run' | 'reset'): void;
  emit(event: string, options?: { scope?: 'global' | 'self' | 'adjacent'; payload?: JsonValue }): void;
  enterSubgraph(id?: Id): void;
  exitSubgraph(): void;

  log(...args: unknown[]): void;
}
