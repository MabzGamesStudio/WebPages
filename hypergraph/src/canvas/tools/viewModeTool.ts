import type { Vec2 } from '../../types';
import type { Hit } from '../../core/geometry/hitTest';
import { panBy } from '../../core/geometry/viewport';
import type { CanvasTool } from './CanvasTool';

/** Screen pixels the pointer may move between press and release and still count as a click. */
const CLICK_SLOP_PX = 4;

interface Press {
  start: Vec2;
  last: Vec2;
  target: Hit;
  /** The pointer moved far enough to be a drag: it pans, and the release is not a click. */
  panning: boolean;
}

let press: Press | null = null;

/**
 * The only tool in view mode. No editing, only interaction:
 *  - click a button  -> select its owner, ctx.raiseButton
 *  - click an object -> select it (the info panel shows it), ctx.raiseClick (fires "click" triggers; changes land in the sandbox)
 *  - click empty space -> clear the selection
 *  - double click an object with a subgraph -> ctx.enterSubgraph
 *  - drag (from anywhere) -> pan; wheel -> zoom (handled by useCanvasInput)
 */
export const viewModeTool: CanvasTool = {
  id: 'view',
  cursor: 'grab',
  cursorFor: (hit) => (press?.panning ? 'grabbing' : hit ? 'pointer' : 'grab'),
  onDeactivate() {
    press = null;
  },
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    press = { start: e.screen, last: e.screen, target: ctx.hitTest(e.world), panning: false };
  },
  onPointerMove(e, ctx) {
    if (!press) return;
    if (!press.panning && Math.hypot(e.screen.x - press.start.x, e.screen.y - press.start.y) > CLICK_SLOP_PX) press.panning = true;
    if (press.panning) {
      ctx.setViewport(panBy(ctx.getViewport(), { x: e.screen.x - press.last.x, y: e.screen.y - press.last.y }));
      press.last = e.screen;
    }
  },
  onPointerUp(_e, ctx) {
    const finished = press;
    press = null;
    if (!finished || finished.panning) return;
    const { target } = finished;
    // The info panel shows what was clicked; clicking empty space shows nothing.
    if (!target) return ctx.clearSelection();
    if (target.kind === 'button') {
      const owner = { kind: target.ownerKind, id: target.ownerId } as const;
      ctx.select([owner]);
      ctx.raiseButton(owner, target.buttonId);
    } else {
      ctx.select([{ kind: target.kind, id: target.id }]);
      ctx.raiseClick({ kind: target.kind, id: target.id });
    }
  },
  onDoubleClick(e, ctx) {
    const hit = ctx.hitTest(e.world);
    if (!hit || hit.kind === 'button') return;
    const object = (hit.kind === 'node' ? ctx.getView().nodes : ctx.getView().edges)[hit.id];
    if (object?.subgraph) ctx.enterSubgraph({ kind: hit.kind, id: hit.id });
  },
};
