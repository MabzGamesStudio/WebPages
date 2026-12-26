import { useEffect, type RefObject } from 'react';
import type { Vec2 } from '../types';
import { isEditableTarget } from '../app/hotkeys';
import { panBy, screenToWorld, zoomAt } from '../core/geometry/viewport';
import { useUiStore } from '../store/uiStore';
import { requestRender } from '../store/renderRequest';
import type { CanvasTool, ToolContext, ToolPointerEvent } from './tools/CanvasTool';
import { createToolContext } from './tools/toolContext';
import { getTool } from './tools/toolRegistry';

/** Wheel zoom speed: one mouse notch (deltaY 100) is about 16 %; a trackpad pinch (ctrlKey, small deltas) is faster per unit. */
const WHEEL_ZOOM_PER_UNIT = 0.0015;
const PINCH_ZOOM_PER_UNIT = 0.01;
/** Pixels per "line" and per "page" when a wheel reports its delta in those units. */
const LINE_PX = 16;
const PAGE_PX = 400;

type Gesture = { kind: 'tool' } | { kind: 'pan'; last: Vec2 } | { kind: 'pinch' };

const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Attaches pointer / wheel / keyboard listeners to the canvas and forwards them to the active tool.
 *
 *  - converts events to ToolPointerEvent (screen + world coords via core/geometry/viewport)
 *  - picks the tool with canvas/tools/toolRegistry.getTool(mode, activeTool)
 *  - handles tool-independent camera input: wheel / pinch zoom (zoomAt), middle-mouse and
 *    space+drag pan, two-finger pinch and pan on touch screens
 *  - updates hover via ctx.hitTest on pointermove (when no button is pressed)
 *  - writes the cursor position to `cursorWorldRef` for the edge rubber band
 *  - sets pointer capture on pointerdown so drags continue outside the canvas
 *
 * Escape is NOT handled here: app/actions.cancelOrExit owns it, and the tools notice when their
 * draft was cancelled.
 */
export function useCanvasInput(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  cursorWorldRef: RefObject<{ x: number; y: number } | null>,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const element: HTMLCanvasElement = canvas;

    const ctx: ToolContext = createToolContext();
    const pointers = new Map<number, Vec2>(); // touch pointers, for pinch
    let gesture: Gesture | null = null;
    let spaceDown = false;
    let pinchLast: { distance: number; center: Vec2 } | null = null;

    const currentTool = (): CanvasTool => {
      const ui = useUiStore.getState();
      return getTool(ui.mode, ui.activeTool);
    };
    let tool = currentTool();

    /** The tool can change under us (toolbar, hotkeys, mode switch): the old one is told, half-done gestures end. */
    const syncTool = (): CanvasTool => {
      const next = currentTool();
      if (next !== tool) {
        tool.onDeactivate?.(ctx);
        gesture = null;
        ctx.setMarquee(null);
        ctx.setEdgeDraft(null);
        tool = next;
        tool.onActivate?.(ctx);
      }
      return tool;
    };

    const screenOf = (event: { clientX: number; clientY: number }): Vec2 => {
      const rect = element.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const toToolEvent = (event: PointerEvent | MouseEvent): ToolPointerEvent => {
      const screen = screenOf(event);
      return {
        screen,
        world: screenToWorld(ctx.getViewport(), screen),
        button: event.button,
        detail: event.detail,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
      };
    };

    const setCursor = (world: Vec2 | null): void => {
      if (gesture?.kind === 'pan' || gesture?.kind === 'pinch') element.style.cursor = 'grabbing';
      else if (spaceDown) element.style.cursor = 'grab';
      else element.style.cursor = tool.cursorFor ? tool.cursorFor(world ? ctx.hitTest(world) : null) : tool.cursor;
    };

    const interruptGesture = (): void => {
      tool.onDeactivate?.(ctx);
      ctx.setMarquee(null);
      ctx.setEdgeDraft(null);
    };

    /* ---------------------------------------------------------------- pointer */

    const onPointerDown = (event: PointerEvent): void => {
      syncTool();
      element.focus({ preventScroll: true });

      if (event.pointerType === 'touch') {
        pointers.set(event.pointerId, screenOf(event));
        if (pointers.size === 2) {
          // the second finger turns whatever the first one started into a camera gesture
          interruptGesture();
          const [a, b] = [...pointers.values()];
          pinchLast = { distance: distance(a, b), center: midpoint(a, b) };
          gesture = { kind: 'pinch' };
          return;
        }
        if (pointers.size > 2) return;
      }

      const wantsPan = event.button === 1 || (event.button === 0 && spaceDown);
      if (event.button !== 0 && event.button !== 1) return;
      event.preventDefault(); // no text selection / middle-click autoscroll
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // the pointer is already gone: nothing to capture
      }

      if (wantsPan) {
        gesture = { kind: 'pan', last: screenOf(event) };
      } else {
        gesture = { kind: 'tool' };
        tool.onPointerDown?.(toToolEvent(event), ctx);
      }
      setCursor(screenToWorld(ctx.getViewport(), screenOf(event)));
    };

    const onPointerMove = (event: PointerEvent): void => {
      syncTool();
      const screen = screenOf(event);
      const world = screenToWorld(ctx.getViewport(), screen);
      cursorWorldRef.current = world;

      if (event.pointerType === 'touch' && pointers.has(event.pointerId)) {
        pointers.set(event.pointerId, screen);
        if (gesture?.kind === 'pinch' && pointers.size >= 2 && pinchLast) {
          const [a, b] = [...pointers.values()];
          const center = midpoint(a, b);
          const span = distance(a, b);
          let viewport = panBy(ctx.getViewport(), { x: center.x - pinchLast.center.x, y: center.y - pinchLast.center.y });
          if (pinchLast.distance > 0 && span > 0) viewport = zoomAt(viewport, center, span / pinchLast.distance, ctx.getProject().settings.zoomLimits);
          ctx.setViewport(viewport);
          pinchLast = { distance: span, center };
          return;
        }
      }

      if (gesture?.kind === 'pan') {
        ctx.setViewport(panBy(ctx.getViewport(), { x: screen.x - gesture.last.x, y: screen.y - gesture.last.y }));
        gesture.last = screen;
        return;
      }

      const e = toToolEvent(event);
      if (gesture?.kind === 'tool') {
        tool.onPointerMove?.(e, ctx);
      } else if (!gesture) {
        ctx.setHover(ctx.hitTest(world));
        tool.onPointerMove?.(e, ctx); // tools with a gesture that spans clicks (create edge) watch the pointer too
      }
      setCursor(world);
      if (ctx.getEdgeDraft()) requestRender(); // the rubber band follows the pointer
    };

    const onPointerUp = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        pointers.delete(event.pointerId);
        if (gesture?.kind === 'pinch') {
          if (pointers.size < 2) {
            gesture = null;
            pinchLast = null;
          }
          return;
        }
      }
      const finished = gesture;
      gesture = null;
      if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
      if (finished?.kind === 'tool') {
        if (event.type === 'pointercancel') interruptGesture();
        else tool.onPointerUp?.(toToolEvent(event), ctx);
      }
      setCursor(screenToWorld(ctx.getViewport(), screenOf(event)));
    };

    const onPointerLeave = (): void => {
      if (!gesture) ctx.setHover(null);
    };

    const onContextMenu = (event: Event): void => event.preventDefault(); // right button is not used; no browser menu over the plane

    const onDoubleClick = (event: MouseEvent): void => {
      if (event.button !== 0 || spaceDown) return;
      syncTool().onDoubleClick?.(toToolEvent(event), ctx);
    };

    /* ------------------------------------------------------------------ wheel */

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? PAGE_PX : 1;
      const delta = event.deltaY * unit;
      const factor = Math.exp(-delta * (event.ctrlKey ? PINCH_ZOOM_PER_UNIT : WHEEL_ZOOM_PER_UNIT));
      ctx.setViewport(zoomAt(ctx.getViewport(), screenOf(event), factor, ctx.getProject().settings.zoomLimits));
    };

    /* --------------------------------------------------------------- keyboard */

    const onCanvasKeyDown = (event: KeyboardEvent): void => {
      syncTool().onKeyDown?.(event, ctx);
    };

    /** Space held = drag pans, whatever the tool. Only counts when the page itself has focus (not a text field or a button). */
    const spaceTarget = (event: KeyboardEvent): boolean => event.target === document.body || event.target === element;
    const onWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || isEditableTarget(event.target) || !spaceTarget(event)) return;
      event.preventDefault(); // the page would scroll
      if (!spaceDown) {
        spaceDown = true;
        setCursor(null);
      }
    };
    const onWindowKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space' && spaceDown) {
        spaceDown = false;
        setCursor(null);
      }
    };
    const onWindowBlur = (): void => {
      spaceDown = false;
    };

    const stopUi = useUiStore.subscribe((state, previous) => {
      if (state.activeTool !== previous.activeTool || state.mode !== previous.mode) {
        syncTool();
        setCursor(null);
      }
    });

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerUp);
    element.addEventListener('pointerleave', onPointerLeave);
    element.addEventListener('dblclick', onDoubleClick);
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('keydown', onCanvasKeyDown);
    element.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onWindowKeyDown);
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('blur', onWindowBlur);
    setCursor(null);

    return () => {
      stopUi();
      tool.onDeactivate?.(ctx);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerUp);
      element.removeEventListener('pointerleave', onPointerLeave);
      element.removeEventListener('dblclick', onDoubleClick);
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('keydown', onCanvasKeyDown);
      element.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [canvasRef, cursorWorldRef]);
}
