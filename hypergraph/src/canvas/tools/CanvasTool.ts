import type { GraphView, Id, MutationMeta, ObjectRef, Project, ProjectRecipe, Rect, Vec2, Viewport } from '../../types';
import type { Hit } from '../../core/geometry/hitTest';
import type { EdgeDraft } from '../../store/interactionStore';

export interface ToolPointerEvent {
  /** CSS px relative to the canvas element. */
  screen: Vec2;
  world: Vec2;
  button: number;
  detail: number; // click count
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * Everything a tool may do. Tools receive this instead of importing stores, so they stay
 * small, testable, and mode-agnostic (the mutator decides whether edits are real or sandboxed).
 */
export interface ToolContext {
  getProject(): Project;
  getView(): GraphView;
  getViewport(): Viewport;
  setViewport(viewport: Viewport): void;

  hitTest(world: Vec2): Hit;
  /** Objects touched by a world-space rectangle, back to front; `only` restricts them to one kind. */
  hitTestRect(rect: Rect, only?: 'node' | 'edge'): ObjectRef[];
  /** Applies grid snapping when enabled. */
  snap(point: Vec2): Vec2;

  getSelection(): { nodeIds: Id[]; edgeIds: Id[] };
  select(refs: ObjectRef[], additive?: boolean): void;
  toggleSelect(ref: ObjectRef): void;
  clearSelection(): void;

  /** Undoable change (edit mode) or sandboxed change (view mode). */
  mutate(label: string, recipe: ProjectRecipe, meta?: MutationMeta): void;

  setHover(hit: Hit): void;
  setMarquee(rect: Rect | null): void;
  setEdgeDraft(draft: EdgeDraft | null): void;
  /** The edge being drawn right now. Escape clears it behind a tool's back, so tools ask instead of remembering. */
  getEdgeDraft(): EdgeDraft | null;

  /** Raises a user trigger (click, button) for the object. */
  raiseClick(ref: ObjectRef): void;
  raiseButton(ownerRef: ObjectRef, buttonId: Id): void;
  enterSubgraph(ref: ObjectRef): void;
  /** Opens the inspector on the object's name so it can be renamed (double click). */
  editObject(ref: ObjectRef): void;
}

export interface CanvasTool {
  id: string;
  /** Cursor while nothing more specific applies. */
  cursor: string;
  /** Cursor over `hit` (null = empty space); also called while a drag is going on, so a tool can show it. */
  cursorFor?(hit: Hit): string;
  onActivate?(ctx: ToolContext): void;
  /** The tool stops being the active one, or its gesture was interrupted (second finger, lost pointer): drop any half-done gesture here. */
  onDeactivate?(ctx: ToolContext): void;
  onPointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  onDoubleClick?(e: ToolPointerEvent, ctx: ToolContext): void;
  onKeyDown?(e: KeyboardEvent, ctx: ToolContext): void;
}
