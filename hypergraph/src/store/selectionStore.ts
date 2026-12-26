import { create } from 'zustand';
import type { GraphView, Id, ObjectRef } from '../types';

/** Current selection inside the active graph view. Cleared when the view changes. */
interface SelectionState {
  nodeIds: Id[];
  edgeIds: Id[];

  /** Replace the selection. */
  set(refs: ObjectRef[]): void;
  /** Add to the selection (shift-click / marquee with modifier). */
  add(refs: ObjectRef[]): void;
  toggle(ref: ObjectRef): void;
  clear(): void;
  selectAll(view: GraphView): void;
  isSelected(ref: ObjectRef): boolean;
}

function split(refs: ObjectRef[]): { nodeIds: Id[]; edgeIds: Id[] } {
  return {
    nodeIds: refs.filter((r) => r.kind === 'node').map((r) => r.id),
    edgeIds: refs.filter((r) => r.kind === 'edge').map((r) => r.id),
  };
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  nodeIds: [],
  edgeIds: [],

  set: (refs) => set(split(refs)),
  add: (refs) => {
    const { nodeIds, edgeIds } = get();
    const next = split(refs);
    set({
      nodeIds: [...new Set([...nodeIds, ...next.nodeIds])],
      edgeIds: [...new Set([...edgeIds, ...next.edgeIds])],
    });
  },
  toggle: (ref) => {
    const key = ref.kind === 'node' ? 'nodeIds' : 'edgeIds';
    const current = get()[key];
    set({ [key]: current.includes(ref.id) ? current.filter((id) => id !== ref.id) : [...current, ref.id] });
  },
  clear: () => set({ nodeIds: [], edgeIds: [] }),
  selectAll: (view) => set({ nodeIds: Object.keys(view.nodes), edgeIds: Object.keys(view.edges) }),
  isSelected: (ref) => (ref.kind === 'node' ? get().nodeIds : get().edgeIds).includes(ref.id),
}));
