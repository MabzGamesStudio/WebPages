import type { Id, Vec2 } from '../../types';
import type { Hit } from '../../core/geometry/hitTest';
import { countParallelEdges, parallelEdgeGeometry } from '../../core/geometry/parallelEdges';
import { createEdgeBetween } from '../../core/model/factories';
import { addEdge } from '../../core/model/mutations';
import type { CanvasTool, ToolContext } from './CanvasTool';
import { CLICK_SLOP_PX, hitToRef } from './hitRef';

interface Drawing {
  tail: Id;
  startScreen: Vec2;
  /** The pointer has left the tail node's neighbourhood at some point (so releasing on the same node is a self-loop). */
  moved: boolean;
  /** The tail was clicked without dragging: the next click on a node finishes the edge. */
  armed: boolean;
}

let drawing: Drawing | null = null;

const nodeUnder = (hit: Hit): Id | null => {
  const ref = hitToRef(hit);
  return ref?.kind === 'node' ? ref.id : null;
};

function finish(ctx: ToolContext): void {
  drawing = null;
  ctx.setEdgeDraft(null);
  ctx.setHover(null);
}

function commit(tailId: Id, headId: Id, ctx: ToolContext): void {
  const view = ctx.getView();
  const tail = view.nodes[tailId];
  const head = view.nodes[headId];
  finish(ctx);
  if (!tail || !head) return;
  // a second edge between the same two nodes must not lie on top of the first
  const geometry = parallelEdgeGeometry(tail, head, countParallelEdges(view.edges, tailId, headId));
  const edge = createEdgeBetween(tail, head, { geometry });
  ctx.mutate('Create edge', (draft) => addEdge(draft, view.id, edge), { source: 'user' });
  ctx.select([{ kind: 'edge', id: edge.id }]);
}

/**
 * Create an edge: press a node -> drag (rubber band via ctx.setEdgeDraft) -> release on another
 * node (or the same node, after dragging away, for a self-loop). Or click the first node and then
 * click the second. Parallel edges between the same two nodes are allowed; the second and later
 * ones get their own lane (a curve beside the others) so they never overlap. Commits with ONE
 * mutate call ("Create edge"). Escape cancels: it is handled globally (app/actions.cancelOrExit),
 * which clears the draft; the tool notices that the draft is gone.
 */
export const createEdgeTool: CanvasTool = {
  id: 'createEdge',
  cursor: 'crosshair',
  cursorFor: () => 'crosshair',
  onDeactivate(ctx) {
    finish(ctx);
  },
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    if (drawing && !ctx.getEdgeDraft()) drawing = null; // cancelled with Escape
    const node = nodeUnder(ctx.hitTest(e.world));

    if (drawing?.armed) {
      if (node) commit(drawing.tail, node, ctx);
      else finish(ctx);
      return;
    }
    if (node) {
      drawing = { tail: node, startScreen: e.screen, moved: false, armed: false };
      ctx.setEdgeDraft({ tail: node, cursor: e.world });
    }
  },
  onPointerMove(e, ctx) {
    if (drawing && !ctx.getEdgeDraft()) drawing = null;
    if (!drawing) return;
    if (!drawing.moved && Math.hypot(e.screen.x - drawing.startScreen.x, e.screen.y - drawing.startScreen.y) > CLICK_SLOP_PX) drawing.moved = true;
    const node = nodeUnder(ctx.hitTest(e.world));
    ctx.setHover(node ? { kind: 'node', id: node } : null); // the node the edge would end at
    ctx.setEdgeDraft({ tail: drawing.tail, cursor: e.world });
  },
  onPointerUp(e, ctx) {
    if (!drawing || drawing.armed) return;
    const node = nodeUnder(ctx.hitTest(e.world));
    if (node && (node !== drawing.tail || drawing.moved)) commit(drawing.tail, node, ctx);
    else if (node === drawing.tail && !drawing.moved) drawing.armed = true; // a plain click on the first node
    else finish(ctx);
  },
};
