import { create } from 'zustand';
import type { Id, Rect, Vec2 } from '../types';
import type { Hit } from '../core/geometry/hitTest';

/** Transient pointer-interaction state drawn by the canvas (hover, marquee, edge being drawn). */
export interface EdgeDraft {
  /** Node the edge is being drawn from. */
  tail: Id;
  cursor: Vec2;
}

interface InteractionState {
  hover: Hit;
  marquee: Rect | null;
  edgeDraft: EdgeDraft | null;
  setHover(hit: Hit): void;
  setMarquee(rect: Rect | null): void;
  setEdgeDraft(draft: EdgeDraft | null): void;
}

export const useInteractionStore = create<InteractionState>((set) => ({
  hover: null,
  marquee: null,
  edgeDraft: null,
  setHover: (hover) => set({ hover }),
  setMarquee: (marquee) => set({ marquee }),
  setEdgeDraft: (edgeDraft) => set({ edgeDraft }),
}));
