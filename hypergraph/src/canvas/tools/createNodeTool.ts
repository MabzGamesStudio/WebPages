import { addNode } from '../../core/model/mutations';
import { createNode } from '../../core/model/factories';
import type { CanvasTool } from './CanvasTool';
import { hitToRef, nextName } from './hitRef';

/**
 * Click empty space to put a new node there (snapped to the grid when snapping is on) and select
 * it. The tool stays active, so several nodes can be placed in a row. Clicking something that is
 * already there selects it instead of stacking a node on top.
 */
export const createNodeTool: CanvasTool = {
  id: 'createNode',
  cursor: 'crosshair',
  cursorFor: () => 'crosshair',
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const existing = hitToRef(ctx.hitTest(e.world));
    if (existing) {
      ctx.select([existing]);
      return;
    }
    const view = ctx.getView();
    const node = createNode(ctx.snap(e.world), { name: nextName(Object.values(view.nodes).map((n) => n.name), 'Node') });
    ctx.mutate('Create node', (draft) => addNode(draft, view.id, node), { source: 'user' });
    ctx.select([{ kind: 'node', id: node.id }]);
  },
};
