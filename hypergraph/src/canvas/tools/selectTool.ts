import type { Id, ObjectRef, Vec2 } from '../../types';
import { EDGE_HANDLE_RADIUS_PX, findEdgeHandle, getEdgeHandles, moveEdgeHandle } from '../../core/geometry/handles';
import { panBy } from '../../core/geometry/viewport';
import { insertWaypoint, removeWaypoint } from '../../core/geometry/waypoints';
import { moveObjects, updateEdge } from '../../core/model/mutations';
import type { CanvasTool, ToolContext } from './CanvasTool';
import { CLICK_SLOP_PX, hitToRef } from './hitRef';

type Gesture =
  /** Pressed, not moved far enough to be a drag yet. */
  | { kind: 'press'; startScreen: Vec2; startWorld: Vec2; target: ObjectRef | null; modifier: boolean; wasSelected: boolean }
  /** Moving the selection. `anchor` is the dragged node's position when the drag began (what snapping aligns); null for an edge. */
  | { kind: 'move'; startWorld: Vec2; anchor: Vec2 | null; applied: Vec2; refs: ObjectRef[]; mergeKey: string }
  | { kind: 'handle'; edgeId: Id; segment: number; part: 'c1' | 'c2' | 'to'; mergeKey: string }
  | { kind: 'pan'; last: Vec2 }
  | { kind: 'button'; owner: ObjectRef; buttonId: string; startScreen: Vec2 };

let gesture: Gesture | null = null;
let dragCounter = 0;

const selectedRefs = (ctx: ToolContext): ObjectRef[] => {
  const { nodeIds, edgeIds } = ctx.getSelection();
  return [...nodeIds.map((id): ObjectRef => ({ kind: 'node', id })), ...edgeIds.map((id): ObjectRef => ({ kind: 'edge', id }))];
};

const isSelected = (ctx: ToolContext, ref: ObjectRef): boolean => {
  const { nodeIds, edgeIds } = ctx.getSelection();
  return (ref.kind === 'node' ? nodeIds : edgeIds).includes(ref.id);
};

/** The grab point of the edge's curve under `world`, when exactly one edge is selected and it can be reshaped. */
function handleAt(world: Vec2, ctx: ToolContext): Extract<Gesture, { kind: 'handle' }> | null {
  const { nodeIds, edgeIds } = ctx.getSelection();
  if (nodeIds.length !== 0 || edgeIds.length !== 1) return null;
  const edge = ctx.getView().edges[edgeIds[0]];
  if (!edge || edge.locked) return null;
  const reach = (EDGE_HANDLE_RADIUS_PX + 2) / ctx.getViewport().zoom;
  const handle = findEdgeHandle(getEdgeHandles(edge), world, reach);
  return handle ? { kind: 'handle', edgeId: edge.id, segment: handle.segment, part: handle.part, mergeKey: `handle:${++dragCounter}` } : null;
}

/** Removes the waypoint of the selected piecewise edge under `world`, if any. Returns whether there was one. */
function removeWaypointAt(world: Vec2, ctx: ToolContext): boolean {
  const view = ctx.getView();
  const { nodeIds, edgeIds } = ctx.getSelection();
  if (nodeIds.length !== 0 || edgeIds.length !== 1) return false;
  const edge = view.edges[edgeIds[0]];
  if (!edge || edge.locked || edge.geometry.kind !== 'piecewise') return false;
  const reach = (EDGE_HANDLE_RADIUS_PX + 2) / ctx.getViewport().zoom;
  const waypoint = findEdgeHandle(getEdgeHandles(edge).filter((h) => h.part === 'to'), world, reach);
  if (!waypoint) return false;
  const geometry = removeWaypoint(edge.geometry, waypoint.segment);
  ctx.mutate('Remove waypoint', (draft) => updateEdge(draft, view.id, edge.id, { geometry }), { source: 'user' });
  return true;
}

/**
 * Alt+click shapes an edge's route: on a waypoint of the selected edge it removes the waypoint, on an
 * edge line it adds one there and the same press goes on dragging it. Returns 'handled' when the press
 * is finished, the drag gesture to continue with, or null when Alt was not used on an edge.
 */
function altPress(world: Vec2, ctx: ToolContext): Gesture | 'handled' | null {
  const view = ctx.getView();
  if (removeWaypointAt(world, ctx)) return 'handled';

  const hit = ctx.hitTest(world);
  if (hit?.kind !== 'edge') return null;
  const edge = view.edges[hit.id];
  const tail = edge && view.nodes[edge.tail];
  const head = edge && view.nodes[edge.head];
  if (!edge || edge.locked || !tail || !head) return null;

  const { geometry, index } = insertWaypoint(edge.geometry, tail.position, head.position, ctx.snap(world));
  const mergeKey = `handle:${++dragCounter}`; // the drag that follows merges into this step
  ctx.select([{ kind: 'edge', id: edge.id }]);
  ctx.mutate('Add waypoint', (draft) => updateEdge(draft, view.id, edge.id, { geometry }), { source: 'user', mergeKey });
  return { kind: 'handle', edgeId: edge.id, segment: index, part: 'to', mergeKey };
}

function dragMove(g: Extract<Gesture, { kind: 'move' }>, world: Vec2, ctx: ToolContext): void {
  const raw = { x: world.x - g.startWorld.x, y: world.y - g.startWorld.y };
  let total = raw;
  if (g.anchor) {
    // snapping aligns the dragged node itself; everything else keeps its offset to it
    const snapped = ctx.snap({ x: g.anchor.x + raw.x, y: g.anchor.y + raw.y });
    total = { x: snapped.x - g.anchor.x, y: snapped.y - g.anchor.y };
  }
  const step = { x: total.x - g.applied.x, y: total.y - g.applied.y };
  if (step.x === 0 && step.y === 0) return;
  const viewId = ctx.getView().id;
  ctx.mutate('Move objects', (draft) => moveObjects(draft, viewId, g.refs, step), { source: 'user', mergeKey: g.mergeKey });
  g.applied = total;
}

function dragHandle(g: Extract<Gesture, { kind: 'handle' }>, world: Vec2, ctx: ToolContext): void {
  const view = ctx.getView();
  const edge = view.edges[g.edgeId];
  if (!edge) return;
  const geometry = moveEdgeHandle(edge.geometry, g, ctx.snap(world));
  if (geometry === edge.geometry) return;
  ctx.mutate('Reshape edge', (draft) => updateEdge(draft, view.id, g.edgeId, { geometry }), { source: 'user', mergeKey: g.mergeKey });
}

/**
 * Edit-mode default tool.
 *  - click: select object (shift/ctrl toggles); click empty space clears
 *  - drag object: move it (and the whole selection) with optional snapping; one undo step per drag
 *    (every drag gets its own mergeKey, so two drags in a row stay two steps)
 *  - drag edge handle: reshape bezier control points / piecewise waypoints
 *  - Alt+click on an edge: add a waypoint there (and keep dragging it); Alt+click or double click on a waypoint: remove it
 *  - drag empty space: pan
 *  - double click: enter the object's subgraph, or rename it when it has none
 *
 * Pressing on an object that is already part of a selection keeps the selection (so the group can
 * be dragged); a plain click on it then narrows the selection to that object when the button is
 * released, a modifier-click takes it out.
 */
export const selectTool: CanvasTool = {
  id: 'select',
  cursor: 'default',
  cursorFor: (hit) => (gesture?.kind === 'move' || gesture?.kind === 'handle' || gesture?.kind === 'pan' ? 'grabbing' : hit ? 'move' : 'default'),
  onDeactivate() {
    gesture = null;
  },
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const modifier = e.shiftKey || e.ctrlKey || e.metaKey;

    if (e.altKey) {
      const shaped = altPress(e.world, ctx);
      if (shaped === 'handled') return;
      if (shaped) {
        gesture = shaped;
        return;
      }
    }

    // built-in buttons (code, notes, dependencies) work while editing too
    const hit = ctx.hitTest(e.world);
    if (hit?.kind === 'button') {
      const owner = (hit.ownerKind === 'node' ? ctx.getView().nodes : ctx.getView().edges)[hit.ownerId];
      if (owner?.buttons.find((b) => b.id === hit.buttonId)?.command) {
        gesture = { kind: 'button', owner: { kind: hit.ownerKind, id: hit.ownerId }, buttonId: hit.buttonId, startScreen: e.screen };
        return;
      }
    }

    const handle = handleAt(e.world, ctx);
    if (handle) {
      gesture = handle;
      return;
    }

    const target = hitToRef(ctx.hitTest(e.world));
    const wasSelected = target ? isSelected(ctx, target) : false;
    if (target && !wasSelected) ctx.select([target], modifier);
    gesture = { kind: 'press', startScreen: e.screen, startWorld: e.world, target, modifier, wasSelected };
  },
  onPointerMove(e, ctx) {
    let g = gesture;
    if (!g) return;

    if (g.kind === 'press') {
      if (Math.hypot(e.screen.x - g.startScreen.x, e.screen.y - g.startScreen.y) <= CLICK_SLOP_PX) return;
      if (g.target) {
        const view = ctx.getView();
        const object = (g.target.kind === 'node' ? view.nodes : view.edges)[g.target.id];
        if (!object) {
          gesture = null;
          return;
        }
        const refs = selectedRefs(ctx);
        g = {
          kind: 'move',
          startWorld: g.startWorld,
          anchor: object.kind === 'node' ? { ...object.position } : null,
          applied: { x: 0, y: 0 },
          refs: refs.length > 0 ? refs : [g.target],
          mergeKey: `move:${++dragCounter}`,
        };
      } else {
        g = { kind: 'pan', last: g.startScreen };
      }
      gesture = g;
    }

    if (g.kind === 'move') dragMove(g, e.world, ctx);
    else if (g.kind === 'handle') dragHandle(g, e.world, ctx);
    else if (g.kind === 'pan') {
      ctx.setViewport(panBy(ctx.getViewport(), { x: e.screen.x - g.last.x, y: e.screen.y - g.last.y }));
      g.last = e.screen;
    }
  },
  onPointerUp(_e, ctx) {
    const g = gesture;
    gesture = null;
    if (g?.kind === 'button') {
      ctx.select([g.owner]);
      ctx.raiseButton(g.owner, g.buttonId);
      return;
    }
    if (!g || g.kind !== 'press') return;
    // released without dragging: it was a click
    if (g.target) {
      if (g.wasSelected && g.modifier) ctx.toggleSelect(g.target);
      else if (g.wasSelected) ctx.select([g.target]);
    } else if (!g.modifier) {
      ctx.clearSelection();
    }
  },
  onDoubleClick(e, ctx) {
    if (ctx.hitTest(e.world)?.kind === 'button') return;
    if (removeWaypointAt(e.world, ctx)) return;
    const target = hitToRef(ctx.hitTest(e.world));
    if (!target) return;
    ctx.select([target]);
    const view = ctx.getView();
    const object = (target.kind === 'node' ? view.nodes : view.edges)[target.id];
    if (object?.subgraph) ctx.enterSubgraph(target);
    else ctx.editObject(target);
  },
};
