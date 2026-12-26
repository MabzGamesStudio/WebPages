import type { Draft } from 'immer';
import type { DeepPartial, GraphEdge, GraphNode, GraphObject, ObjectRef, PartialEdgeAppearance, PartialNodeAppearance } from '../../types';
import { resetAppearance, updateObjects } from '../../core/model/mutations';
import { mutateActive } from '../../store/mutator';
import { own } from '../../core/model/queries';
import { currentViewIdNow } from '../../store/navigationController';
import type { InspectorSelection } from './selectionTypes';

/**
 * Writes inspector changes. Every call is ONE undoable mutation on the active project (real in
 * edit mode), applied to every selected object of the matching kind. A `mergeKey` makes
 * consecutive changes to the same field (dragging a color, scrubbing a number) one undo step.
 */
export interface Edit {
  /** Different patches for nodes and edges. */
  objects(label: string, patch: { node?: DeepPartial<GraphNode>; edge?: DeepPartial<GraphEdge> }, mergeKey?: string): void;
  /** The same patch on nodes and edges: fields both have (name, tags, locked, data...). */
  both(label: string, patch: DeepPartial<GraphNode> & DeepPartial<GraphEdge>, mergeKey?: string): void;
  /** Appearance overrides, one per kind. */
  appearance(label: string, patch: { node?: PartialNodeAppearance; edge?: PartialEdgeAppearance }, mergeKey?: string): void;
  /** Forgets explicit appearance values (all of them, or the given dotted paths) so the objects inherit again. */
  resetAppearance(label: string, paths?: string[]): void;
  /** Changes each selected object by hand (its own tags, its own data): the function gets the live draft of every object. */
  each(label: string, change: (object: Draft<GraphObject>) => void, mergeKey?: string): void;
  /** Anything else: a recipe over the project, with the ids of the selection at hand. */
  run(label: string, recipe: Parameters<typeof mutateActive>[1], mergeKey?: string): void;
  refs: ObjectRef[];
}

export function useEdit(selection: InspectorSelection): Edit {
  const refs: ObjectRef[] = [
    ...selection.nodes.map((n): ObjectRef => ({ kind: 'node', id: n.id })),
    ...selection.edges.map((e): ObjectRef => ({ kind: 'edge', id: e.id })),
  ];
  const meta = (mergeKey?: string) => ({ source: 'user' as const, mergeKey: mergeKey ? `inspector:${mergeKey}` : undefined });
  const objects: Edit['objects'] = (label, patch, mergeKey) =>
    mutateActive(label, (draft) => updateObjects(draft, currentViewIdNow(), refs, patch), meta(mergeKey));

  return {
    refs,
    objects,
    both: (label, patch, mergeKey) => objects(label, { node: patch, edge: patch }, mergeKey),
    appearance: (label, patch, mergeKey) =>
      objects(label, { node: patch.node ? { appearance: patch.node } : undefined, edge: patch.edge ? { appearance: patch.edge } : undefined }, mergeKey),
    resetAppearance: (label, paths) => mutateActive(label, (draft) => resetAppearance(draft, currentViewIdNow(), refs, paths), meta()),
    each: (label, change, mergeKey) =>
      mutateActive(
        label,
        (draft) => {
          const view = own(draft.views, currentViewIdNow());
          if (!view) return;
          for (const ref of refs) {
            const object = ref.kind === 'node' ? own(view.nodes, ref.id) : own(view.edges, ref.id);
            if (object) change(object as Draft<GraphObject>);
          }
        },
        meta(mergeKey),
      ),
    run: (label, recipe, mergeKey) => mutateActive(label, recipe, meta(mergeKey)),
  };
}

/** True when the values are not all the same (a multi-selection whose objects differ). */
export function differs<T>(values: readonly T[], equal: (a: T, b: T) => boolean = Object.is): boolean {
  return values.some((v) => !equal(v, values[0]));
}
