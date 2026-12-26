import type { GraphObject, Rect } from '../../types';
import { createStyleResolver } from '../../core/appearance/resolve';
import { getObjectBounds } from '../../core/geometry/bounds';
import { getBadgePosition } from '../../core/geometry/edgePaths';
import { visibleWorldRect } from '../../core/geometry/viewport';
import { rectsIntersect } from '../../utils/math';
import { drawButtons } from './drawButtons';
import { drawEdge } from './drawEdge';
import { drawGrid } from './drawGrid';
import { drawNode } from './drawNode';
import { drawEdgeDraft, drawMarquee } from './drawOverlays';
import { drawEdgeSelection, drawNodeSelection } from './drawSelection';
import type { RenderScene } from './renderTypes';

/** Views with fewer objects than this are drawn without checking what is on screen: the canvas clips for free. */
const CULL_THRESHOLD = 150;
/** Hidden objects stay visible, faintly, in edit mode: otherwise there would be no way to select them and bring them back. */
const HIDDEN_GHOST_ALPHA = 0.28;

/** Screen pixels added around the window when culling, for what is not measured (text spilling out of a shape). */
const CULL_MARGIN_PX = 160;

/** Objects that threw while drawing, reported once each so a broken one cannot flood the console. */
const reported = new Set<string>();

function reportOnce(id: string, error: unknown): void {
  if (reported.has(id)) return;
  if (reported.size > 200) reported.clear();
  reported.add(id);
  console.warn(`Could not draw ${id}:`, error);
}

/**
 * Renders one frame. Pipeline:
 *   1. clear + background color                       (screen space)
 *   2. grid                                           (screen space)
 *   3. apply viewport transform -> world space
 *   4. objects in view.zOrder: resolve appearance, then drawEdge / drawNode
 *   5. buttons, selection + hover chrome
 *   6. overlays: marquee, edge draft
 *
 * Every object is drawn inside its own try/catch: one object with bad data (a missing endpoint,
 * a script that set a nonsense value) is skipped, the rest of the frame still draws.
 */
export function renderScene(ctx: CanvasRenderingContext2D, scene: RenderScene): void {
  const { project, view, viewport, canvasSize, devicePixelRatio: dpr } = scene;
  const styles = createStyleResolver(project, scene.overrides);

  // 1. clear + background (CSS pixel space)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);
  ctx.fillStyle = project.settings.backgroundColor;
  ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);

  // 2. grid
  if (scene.showGrid) drawGrid(ctx, viewport, canvasSize, project.settings);

  // 3. world transform
  ctx.setTransform(dpr * viewport.zoom, 0, 0, dpr * viewport.zoom, dpr * viewport.x, dpr * viewport.y);

  // what is on screen, when it is worth checking
  const margin = CULL_MARGIN_PX / viewport.zoom;
  const window: Rect | null =
    view.zOrder.length >= CULL_THRESHOLD
      ? (() => {
          const visible = visibleWorldRect(viewport, canvasSize);
          return { x: visible.x - margin, y: visible.y - margin, w: visible.w + 2 * margin, h: visible.h + 2 * margin };
        })()
      : null;
  const onScreen = (object: GraphObject): boolean => window === null || rectsIntersect(getObjectBounds(object, view, styles, viewport.zoom), window);

  // 4. content
  for (const id of view.zOrder) {
    const edge = view.edges[id];
    const node = edge ? undefined : view.nodes[id];
    const object: GraphObject | undefined = edge ?? node;
    if (!object || (object.hidden && scene.mode === 'view')) continue;
    try {
      if (!onScreen(object)) continue;
      ctx.save();
      if (object.hidden) ctx.globalAlpha = HIDDEN_GHOST_ALPHA;
      if (object.kind === 'edge') drawEdge(ctx, object, styles.edge(object), view, styles, viewport.zoom);
      else drawNode(ctx, object, styles.node(object), viewport.zoom);
      ctx.restore();
    } catch (error) {
      ctx.restore();
      reportOnce(id, error);
    }
  }

  // 5. buttons + selection chrome (above all content)
  const hover = scene.hover;
  for (const id of view.zOrder) {
    const object = (view.edges[id] ?? view.nodes[id]) as GraphObject | undefined;
    if (!object || (object.hidden && scene.mode === 'view')) continue;
    try {
      if (!onScreen(object)) continue;
      if (object.buttons.length > 0) {
        const anchor = object.kind === 'node' ? object.position : getBadgePosition(object, view, styles, viewport.zoom);
        const hoveredButton = hover?.kind === 'button' && hover.ownerId === id ? hover.buttonId : null;
        drawButtons(ctx, object, anchor, scene.mode, viewport.zoom, hoveredButton);
      }
      const selected = object.kind === 'node' ? scene.selection.nodeIds.has(id) : scene.selection.edgeIds.has(id);
      const hovered = hover !== null && hover.kind === object.kind && hover.id === id;
      if (!selected && !hovered) continue;
      if (object.kind === 'node') drawNodeSelection(ctx, object, styles, viewport.zoom, hovered && !selected);
      else {
        const single = scene.selection.nodeIds.size + scene.selection.edgeIds.size === 1;
        drawEdgeSelection(ctx, object, view, styles, viewport.zoom, hovered && !selected, selected && single && scene.mode === 'edit');
      }
    } catch (error) {
      reportOnce(id, error);
    }
  }

  // 6. overlays
  try {
    if (scene.marquee) drawMarquee(ctx, scene.marquee, viewport.zoom);
    if (scene.edgeDraft) drawEdgeDraft(ctx, scene.edgeDraft, view, styles, scene.cursorWorld ?? scene.edgeDraft.cursor, viewport.zoom);
  } catch (error) {
    reportOnce('overlay', error);
  }
}
