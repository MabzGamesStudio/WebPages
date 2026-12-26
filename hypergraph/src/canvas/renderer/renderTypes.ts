import type { AnimationOverrides, AppMode, GraphView, Id, Project, Rect, Vec2, Viewport } from '../../types';
import type { Hit } from '../../core/geometry/hitTest';
import type { EdgeDraft } from '../../store/interactionStore';

/**
 * Immutable description of one frame. The renderer is a pure function of a RenderScene:
 * it reads nothing from stores, so it is easy to test and to reuse (thumbnails, export).
 */
export interface RenderScene {
  project: Project;
  view: GraphView;
  viewport: Viewport;
  /** Canvas size in CSS pixels. */
  canvasSize: { w: number; h: number };
  devicePixelRatio: number;
  mode: AppMode;
  showGrid: boolean;
  selection: { nodeIds: ReadonlySet<Id>; edgeIds: ReadonlySet<Id> };
  hover: Hit;
  /** Per-object animation output, layered over stored appearance. */
  overrides: ReadonlyMap<Id, AnimationOverrides>;
  marquee: Rect | null;
  edgeDraft: EdgeDraft | null;
  /** Pointer position in world space (for the edge draft rubber band). */
  cursorWorld: Vec2 | null;
}
