import { useEffect, useRef } from 'react';
import { Vec, v, sub, dist, mid, deg, angleOf, add } from '../geom/vec';
import { Seg, bbox, nearest, boxOf } from '../geom/segment';
import { intersect } from '../geom/intersect';
import { translation } from '../geom/matrix';
import * as store from '../model/store';
import type { State } from '../model/store';
import type { Shape } from '../model/types';
import { createShape, hitShape, keyPoints, shapeBox, toPaths, transformShape } from '../model/shapes';
import { fillet, trim } from '../model/ops';
import { makeRegion, isLinked } from '../model/fills';
import { extrude, pickHandle, handleSeg, Handle } from '../model/extend';
import { fmt } from '../io/svgExport';
import { drawShape, trace } from './render';
import { snap, Snap } from './snap';
import { gripsFor, Grip } from './grips';
import * as tools from './tools';
import { fitView, size } from './view';

const RULER = 22;

type Drag =
  | { kind: 'pan'; start: Vec; view: Vec; tapDeselect?: boolean }
  | { kind: 'move'; anchor: Vec; screen: Vec; originals: Shape[]; active: boolean }
  | { kind: 'grip'; grip: Grip; id: string; screen: Vec; active: boolean }
  | { kind: 'box'; start: Vec; end: Vec; additive: boolean }
  | { kind: 'draw'; screen: Vec; firstPoint: boolean }
  | { kind: 'node'; screen: Vec }
  | { kind: 'tune'; index: number; part: 'node' | 'out' | 'in' }
  | { kind: 'extend'; screen: Vec; picked: boolean };

export default function CanvasView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let drag: Drag | null = null;
    let marker: Snap | null = null;
    let spaceDown = false;
    let shift = false;
    let frame = 0;
    let filletFirst: { id: string; p: Vec } | null = null;
    let grab: { id: string; handle: Handle; at: Vec } | null = null;
    let ghost: Shape | null = null;
    const pointers = new Map<number, Vec>();
    let pinch: { d: number; c: Vec } | null = null;

    const toWorld = (p: Vec, s = store.get()) => v((p.x - s.view.x) / s.view.zoom, (p.y - s.view.y) / s.view.zoom);
    const toScreen = (p: Vec, s = store.get()) => v(p.x * s.view.zoom + s.view.x, p.y * s.view.zoom + s.view.y);
    const local = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return v(e.clientX - r.left, e.clientY - r.top);
    };
    const zoomAt = (screen: Vec, factor: number) => {
      const s = store.get();
      const zoom = Math.max(0.02, Math.min(2000, s.view.zoom * factor));
      const w = toWorld(screen, s);
      store.set({ view: { zoom, x: screen.x - w.x * zoom, y: screen.y - w.y * zoom } });
    };

    const hit = (p: Vec, s: State) => {
      const tol = 7 / s.view.zoom;
      for (let i = s.doc.shapes.length - 1; i >= 0; i--) {
        const shape = s.doc.shapes[i];
        if (shape.visible && !shape.locked && hitShape(shape, p, tol)) return shape;
      }
      return null;
    };

    const activeGrips = (s: State) => {
      if (s.tool !== 'select' || s.selection.length !== 1) return [];
      const shape = store.selected(s)[0];
      return shape && !shape.locked && shape.visible ? gripsFor(shape).map((g) => ({ g, id: shape.id })) : [];
    };

    const drawingSnap = (screen: Vec, e?: { altKey: boolean }) => {
      const s = store.get();
      return snap(s, toWorld(screen, s), { from: tools.lastPoint(), constrain: shift, free: e?.altKey });
    };

    /** Topmost object whose outline is under the pointer; fills are never edit targets. */
    const edge = (p: Vec, s: State, skip?: string) => {
      const tol = 9 / s.view.zoom;
      let found: { shape: Shape; seg: Seg; d: number } | null = null;
      for (let i = s.doc.shapes.length - 1; i >= 0; i--) {
        const shape = s.doc.shapes[i];
        if (!shape.visible || shape.id === skip || isLinked(shape) || shape.name === 'Region') continue;
        for (const path of toPaths(shape)) for (const seg of path.segs) {
          const d = nearest(seg, p).d;
          if (d <= tol && (!found || d < found.d - 1e-9)) found = { shape, seg, d };
        }
      }
      return found;
    };

    // ---- extrude ----------------------------------------------------------
    const extrudeAt = (screen: Vec, e: { altKey: boolean }) => {
      const s = store.get();
      const shape = s.doc.shapes.find((x) => x.id === grab?.id);
      if (!grab || !shape) return null;
      const world = toWorld(screen, s);
      const found = snap(s, world, { exclude: [shape.id], free: e.altKey });
      const under = edge(world, s, shape.id);
      // Characteristic points win; otherwise a curve under the pointer is the thing to reach.
      const exact = !['nearest', 'grid', 'none'].includes(found.kind);
      const target = !exact && under ? { p: world, curve: under.seg } : { p: found.p };
      marker = !exact && under ? { p: nearest(under.seg, world).p, kind: 'nearest' } : found;
      return { shape, next: extrude(shape, grab.handle, target, []) };
    };
    const startExtrude = (p: Vec) => {
      const s = store.get();
      const found = edge(p, s);
      const handle = found && !found.shape.locked ? pickHandle(found.shape, p) : null;
      if (!found || !handle) return store.notify('Click a line, an arc, or a straight side of a rectangle or path.');
      grab = { id: found.shape.id, handle, at: p };
      store.set({ selection: [found.shape.id], message: 'Now click the point or curve to reach, or click the same spot for the next intersection.' });
    };
    const finishExtrude = (screen: Vec, e: { altKey: boolean }) => {
      const s = store.get();
      let result = extrudeAt(screen, e);
      if (grab && result && dist(toScreen(grab.at, s), screen) < 8) {
        const others = s.doc.shapes.filter((x) => x.visible && x.id !== grab!.id && !isLinked(x) && x.name !== 'Region' && x.type !== 'text')
          .flatMap((x) => toPaths(x).flatMap((q) => q.segs));
        result = { shape: result.shape, next: extrude(result.shape, grab.handle, null, others) };
      }
      if (!result?.next) return store.notify('That target cannot be reached from there. Try another, or press Esc.');
      grab = null; ghost = null; marker = null;
      if (store.replaceShapes([result.shape.id], [result.next])) store.notify('Extruded.');
    };

    // ---- painting -------------------------------------------------------
    const paint = () => {
      frame = 0;
      const s = store.get();
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      size.w = width; size.h = height;
      const { view, settings, doc } = s;
      const px = 1 / view.zoom;
      const world = () => ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y);
      const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tl = toWorld(v(0, 0), s), br = toWorld(v(width, height), s);
      const extent = (Math.abs(br.x - tl.x) + Math.abs(br.y - tl.y)) * 2 + Math.abs(tl.x) + Math.abs(tl.y) + 1e4;

      screen();
      ctx.fillStyle = '#d5d9e0';
      ctx.fillRect(0, 0, width, height);
      world();
      const { width: aw, height: ah, transparent, background } = doc.artboard;
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,.2)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = transparent ? '#ffffff' : background;
      ctx.fillRect(0, 0, aw, ah);
      ctx.restore();
      if (transparent) {
        const cell = 10 * px;
        const x0 = Math.max(0, tl.x), y0 = Math.max(0, tl.y), x1 = Math.min(aw, br.x), y1 = Math.min(ah, br.y);
        ctx.fillStyle = '#e8eaee';
        for (let i = Math.floor(x0 / cell); i * cell < x1; i++)
          for (let j = Math.floor(y0 / cell); j * cell < y1; j++)
            if ((i + j) % 2) ctx.fillRect(i * cell, j * cell, Math.min(cell, aw - i * cell), Math.min(cell, ah - j * cell));
      }

      for (const shape of doc.shapes) if (!shape.construction) drawShape(ctx, shape, settings.outline, px, extent);

      if (settings.gridVisible) {
        const major = Math.max(1, settings.gridMajor);
        let step = settings.gridSize;
        while (step * view.zoom < 7) step *= major > 1 ? major : 2;
        ctx.lineWidth = px;
        for (const axis of ['x', 'y'] as const) {
          for (let i = Math.floor(tl[axis] / step); i * step <= br[axis]; i++) {
            const at = i * step;
            const isMajor = Math.abs(at / (settings.gridSize * major) - Math.round(at / (settings.gridSize * major))) < 1e-6;
            ctx.strokeStyle = i === 0 ? 'rgba(220,38,38,.55)' : isMajor ? 'rgba(71,85,105,.28)' : 'rgba(100,116,139,.13)';
            ctx.beginPath();
            if (axis === 'x') { ctx.moveTo(at, tl.y); ctx.lineTo(at, br.y); }
            else { ctx.moveTo(tl.x, at); ctx.lineTo(br.x, at); }
            ctx.stroke();
          }
        }
      }
      for (const shape of doc.shapes) if (shape.construction) drawShape(ctx, shape, settings.outline, px, extent);

      // Selection outlines.
      for (const shape of store.selected(s)) {
        if (!shape.visible) continue;
        const ghost = { ...shape, construction: false, opacity: 1, fills: [], stroke: { ...shape.stroke, enabled: true, color: '#2563eb', width: 1.5 * px, opacity: 1, dash: '' } } as Shape;
        drawShape(ctx, ghost, false, px, extent);
      }
      if (s.tool !== 'extend') { grab = null; ghost = null; }
      if (grab) {
        const { seg, point } = handleSeg(grab.handle);
        ctx.beginPath(); trace(ctx, [{ segs: [seg], closed: false }]);
        ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 3 * px; ctx.setLineDash([]); ctx.stroke();
        if (point) { ctx.beginPath(); ctx.arc(point.x, point.y, 6 * px, 0, Math.PI * 2); ctx.fillStyle = '#ea580c'; ctx.fill(); }
        if (ghost) drawShape(ctx, { ...ghost, construction: false, opacity: 1, fills: [], stroke: { ...ghost.stroke, enabled: true, color: '#ea580c', width: 1.5 * px, opacity: 1, dash: `${6 * px} ${4 * px}` } } as Shape, false, px, extent);
      }
      // Drafts.
      for (const p of tools.previews(s.cursor))
        drawShape(ctx, { ...p, construction: false, stroke: { ...p.stroke, enabled: true, color: '#2563eb', width: 1.5 * px, dash: '' } }, false, px, extent);

      screen();
      const dot = (p: Vec, r: number, fill: string, stroke = '#2563eb', square = true) => {
        ctx.beginPath();
        if (square) ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
        else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = fill; ctx.fill();
        ctx.strokeStyle = stroke; ctx.lineWidth = 1.25; ctx.setLineDash([]); ctx.stroke();
      };
      for (const { g } of activeGrips(s)) {
        const p = toScreen(g.p, s);
        if (g.anchor) {
          const a = toScreen(g.anchor, s);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(p.x, p.y);
          ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 1.25; ctx.setLineDash([]); ctx.stroke();
        }
        if (g.kind === 'handle') dot(p, 5, '#fff7ed', '#ea580c', false);
        else dot(p, 4, g.kind === 'move' ? '#2563eb' : '#ffffff');
      }
      tools.draft.nodes.forEach((n, index) => {
        const p = toScreen(n.p, s);
        const h = tools.handleOf(tools.draft.nodes, index);
        if (tools.draft.nodes.length > 1 || n.h) {
          const out = toScreen(add(n.p, h), s), back = toScreen(sub(n.p, h), s);
          ctx.beginPath(); ctx.moveTo(out.x, out.y); ctx.lineTo(back.x, back.y);
          ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 1.25; ctx.setLineDash([]); ctx.stroke();
          dot(out, 5, '#fff7ed', '#ea580c', false); dot(back, 5, '#fff7ed', '#ea580c', false);
        }
        dot(p, 4, '#fff');
      });
      for (const q of tools.draft.points) dot(toScreen(q, s), 3, '#2563eb', '#2563eb', false);

      const label = (text: string, at: Vec) => {
        ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
        const w = ctx.measureText(text).width;
        const x = Math.min(at.x + 14, width - w - 12), y = Math.min(at.y + 24, height - 8);
        ctx.fillStyle = 'rgba(15,23,42,.88)';
        ctx.fillRect(x - 6, y - 14, w + 12, 20);
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(text, x, y);
      };
      const f = (n: number) => fmt(n, settings.precision);
      if (s.tool === 'measure' && tools.draft.points.length) {
        const a = tools.draft.points[0], b = tools.draft.points[1] ?? s.cursor;
        if (b) {
          const p = toScreen(a, s), q = toScreen(b, s);
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = '#db2777'; ctx.lineWidth = 1.5; ctx.stroke();
          label(`d ${f(dist(a, b))}  Δx ${f(b.x - a.x)}  Δy ${f(b.y - a.y)}  ∠ ${f(deg(angleOf(a, b)))}°`, toScreen(mid(a, b), s));
        }
      } else if (s.cursor && tools.lastPoint()) {
        const a = tools.lastPoint()!;
        const text = s.tool === 'arc' && tools.draft.points.length === 2 ? `sweep ${f(deg(tools.draft.sweep))}°`
          : s.tool === 'rect' || s.tool === 'ellipse' ? `${f(Math.abs(s.cursor.x - a.x))} × ${f(Math.abs(s.cursor.y - a.y))}`
          : `${f(dist(a, s.cursor))} < ${f(deg(angleOf(a, s.cursor)))}°`;
        label(text, toScreen(s.cursor, s));
      }

      // Snap marker: a different glyph per snap type, as in CAD.
      if (marker && marker.kind !== 'none' && (s.tool !== 'select' || drag?.kind === 'move' || drag?.kind === 'grip') && (s.tool !== 'extend' || grab) && s.tool !== 'pan') {
        const p = toScreen(marker.p, s), r = 6;
        ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 2; ctx.setLineDash([]);
        ctx.beginPath();
        switch (marker.kind) {
          case 'end': ctx.rect(p.x - r, p.y - r, 2 * r, 2 * r); break;
          case 'mid': ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y + r); ctx.lineTo(p.x - r, p.y + r); ctx.closePath(); break;
          case 'center': ctx.arc(p.x, p.y, r, 0, Math.PI * 2); break;
          case 'quad': ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y); ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y); ctx.closePath(); break;
          case 'intersection': ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y + r); ctx.moveTo(p.x + r, p.y - r); ctx.lineTo(p.x - r, p.y + r); break;
          case 'tangent': ctx.arc(p.x, p.y, r - 1, 0, Math.PI * 2); ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y - r); break;
          case 'perpendicular': ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x - r, p.y + r); ctx.lineTo(p.x + r, p.y + r); ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x, p.y); ctx.lineTo(p.x, p.y + r); break;
          default: ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x + r, p.y); ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x, p.y + r);
        }
        ctx.stroke();
      }

      if (drag?.kind === 'box') {
        const crossing = drag.end.x < drag.start.x;
        ctx.fillStyle = crossing ? 'rgba(22,163,74,.12)' : 'rgba(37,99,235,.12)';
        ctx.strokeStyle = crossing ? '#16a34a' : '#2563eb';
        ctx.lineWidth = 1;
        ctx.setLineDash(crossing ? [5, 4] : []);
        ctx.fillRect(drag.start.x, drag.start.y, drag.end.x - drag.start.x, drag.end.y - drag.start.y);
        ctx.strokeRect(drag.start.x, drag.start.y, drag.end.x - drag.start.x, drag.end.y - drag.start.y);
        ctx.setLineDash([]);
      }

      if (settings.rulers) {
        let step = 1;
        const nice = [1, 2, 5];
        outer: for (let mag = 0.001; mag < 1e7; mag *= 10) for (const n of nice) if (n * mag * view.zoom >= 56) { step = n * mag; break outer; }
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(0, 0, width, RULER);
        ctx.fillRect(0, 0, RULER, height);
        ctx.strokeStyle = '#94a3b8'; ctx.fillStyle = '#475569'; ctx.lineWidth = 1;
        ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
        for (const axis of ['x', 'y'] as const) {
          for (let i = Math.floor(tl[axis] / step); i * step <= br[axis]; i++) {
            const at = i * step, q = toScreen(v(at, at), s)[axis];
            if (q < RULER) continue;
            ctx.beginPath();
            if (axis === 'x') { ctx.moveTo(q, 8); ctx.lineTo(q, RULER); ctx.stroke(); ctx.fillText(fmt(at, 4), q + 3, 10); }
            else {
              ctx.moveTo(8, q); ctx.lineTo(RULER, q); ctx.stroke();
              ctx.save(); ctx.translate(10, q - 3); ctx.rotate(-Math.PI / 2); ctx.fillText(fmt(at, 4), 0, 0); ctx.restore();
            }
          }
        }
        if (s.cursor) {
          const c = toScreen(s.cursor, s);
          ctx.fillStyle = '#ea580c';
          ctx.fillRect(c.x - 0.5, 0, 1, RULER);
          ctx.fillRect(0, c.y - 0.5, RULER, 1);
        }
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, 0, RULER, RULER);
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };

    // ---- tool actions ----------------------------------------------------
    const bucket = (p: Vec) => {
      const s = store.get();
      const found = makeRegion(s.doc, p);
      if (!found) return store.notify('No closed region there. Check for gaps between curves.');
      const fills = s.style.fills.length ? s.style.fills : [{ type: 'solid' as const, color: '#2563eb', opacity: 1 }];
      const region = createShape({ type: 'path', paths: found.paths, link: found.link }, { fills, stroke: { ...s.style.stroke, enabled: false } });
      region.name = 'Region';
      // Fills sit under the linework that bounds them, above earlier fills.
      const shapes = [...s.doc.shapes];
      let at = 0;
      shapes.forEach((x, i) => { if (x.name === 'Region') at = i + 1; });
      shapes.splice(at, 0, region);
      store.commit({ ...s.doc, shapes }, { selection: [region.id] });
      store.notify('Region filled. It follows its boundary when that changes.');
    };

    const doTrim = (p: Vec) => {
      const s = store.get();
      const target = edge(p, s)?.shape;
      if (!target || target.locked) return;
      const made = trim(target, s.doc.shapes.filter((x) => x.id !== target.id && x.visible && !isLinked(x) && x.name !== 'Region'), p);
      if (made) store.replaceShapes([target.id], made, []);
    };

    const doFillet = (p: Vec) => {
      const s = store.get();
      const target = hit(p, s);
      if (target?.type !== 'line') return store.notify('Fillet works on two segments.');
      if (!filletFirst || filletFirst.id === target.id) {
        filletFirst = { id: target.id, p };
        store.set({ selection: [target.id], message: 'Now click the second segment.' });
        return;
      }
      const first = s.doc.shapes.find((x) => x.id === filletFirst!.id);
      const made = first && fillet(first, filletFirst.p, target, p, s.settings.filletRadius);
      filletFirst = null;
      if (!made) return store.notify('Those segments are parallel, or the radius is zero.');
      if (store.replaceShapes([first!.id, target.id], made, [made[1].id])) store.notify('');
    };

    // ---- events ----------------------------------------------------------
    const down = (e: PointerEvent) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      canvas.setPointerCapture(e.pointerId);
      const screen = local(e);
      pointers.set(e.pointerId, screen);
      shift = e.shiftKey;
      if (pointers.size === 2) {
        if (drag?.kind === 'move' || drag?.kind === 'grip') store.cancelGesture();
        drag = null;
        const [a, b] = [...pointers.values()];
        pinch = { d: dist(a, b), c: mid(a, b) };
        return;
      }
      const s = store.get();
      const world = toWorld(screen, s);
      if (e.button === 1 || spaceDown || s.tool === 'pan') { drag = { kind: 'pan', start: screen, view: v(s.view.x, s.view.y) }; return; }
      if (e.button === 2) { tools.finish(); tools.reset(); filletFirst = null; grab = null; ghost = null; store.set({}); return; }
      if (s.tool === 'select') {
        const reach = e.pointerType === 'touch' ? 18 : 8;
        const grip = activeGrips(s).find(({ g }) => dist(toScreen(g.p, s), screen) <= reach);
        if (grip) { drag = { kind: 'grip', grip: grip.g, id: grip.id, screen, active: false }; return; }
        const shape = hit(world, s);
        if (shape) {
          let selection = s.selection;
          if (e.shiftKey || e.ctrlKey || e.metaKey) {
            selection = selection.includes(shape.id) ? selection.filter((i) => i !== shape.id) : [...selection, shape.id];
          } else if (!selection.includes(shape.id)) selection = [shape.id];
          store.set({ selection });
          const originals = s.doc.shapes.filter((x) => selection.includes(x.id) && !x.locked);
          // Grab by a characteristic point when the press is near one, so it lands exactly on targets.
          const key = originals.flatMap(keyPoints).find((k) => dist(k.p, world) < 10 / s.view.zoom);
          const anchor = key?.p ?? snap(s, world, { exclude: s.doc.shapes.map((x) => x.id) }).p;
          drag = { kind: 'move', anchor, screen, originals, active: false };
        } else if (e.pointerType === 'touch') {
          drag = { kind: 'pan', start: screen, view: v(s.view.x, s.view.y), tapDeselect: true };
        } else drag = { kind: 'box', start: screen, end: screen, additive: e.shiftKey };
        return;
      }
      if (s.tool === 'extend') {
        const fresh = !grab;
        if (fresh) startExtrude(world);
        if (grab) drag = { kind: 'extend', screen, picked: fresh };
        return;
      }
      if (s.tool === 'bezier') {
        // Grab an existing handle or node before adding another.
        const nodes = tools.draft.nodes, reach = e.pointerType === 'touch' ? 18 : 8;
        for (let i = nodes.length - 1; i >= 0; i--) {
          const h = tools.handleOf(nodes, i);
          const part = dist(toScreen(add(nodes[i].p, h), s), screen) <= reach ? 'out'
            : dist(toScreen(sub(nodes[i].p, h), s), screen) <= reach ? 'in'
              : i > 0 && dist(toScreen(nodes[i].p, s), screen) <= reach ? 'node' : null;
          if (part && (nodes.length > 1 || nodes[i].h)) { drag = { kind: 'tune', index: i, part }; return; }
        }
      }
      if (s.tool === 'fill' || s.tool === 'trim' || s.tool === 'fillet') { drag = { kind: 'draw', screen, firstPoint: false }; return; }
      marker = drawingSnap(screen, e);
      store.set({ cursor: marker.p });
      if (s.tool === 'bezier') {
        const first = tools.draft.nodes[0];
        if (first && tools.draft.nodes.length > 1 && dist(toScreen(first.p, s), screen) < 10) { tools.finish(true); return; }
        tools.addPoint(marker.p);
        drag = { kind: 'node', screen };
        return;
      }
      drag = { kind: 'draw', screen, firstPoint: tools.draft.points.length === 0 };
    };

    const move = (e: PointerEvent) => {
      const screen = local(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, screen);
      shift = e.shiftKey;
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = dist(a, b), c = mid(a, b), s = store.get();
        store.set({ view: { ...s.view, x: s.view.x + c.x - pinch.c.x, y: s.view.y + c.y - pinch.c.y } });
        if (pinch.d > 0) zoomAt(c, d / pinch.d);
        pinch = { d, c };
        return;
      }
      const s = store.get();
      const world = toWorld(screen, s);
      if (drag?.kind === 'pan') {
        if (dist(screen, drag.start) > 4) drag.tapDeselect = false;
        store.set({ view: { ...s.view, x: drag.view.x + screen.x - drag.start.x, y: drag.view.y + screen.y - drag.start.y } });
        return;
      }
      if (drag?.kind === 'box') { drag.end = screen; schedule(); return; }
      if (drag?.kind === 'move' || drag?.kind === 'grip') {
        if (!drag.active) {
          if (dist(screen, drag.screen) < 4) return;
          drag.active = true;
          store.beginGesture();
        }
        const d = drag;
        if (d.kind === 'move') {
          const ids = d.originals.map((x) => x.id);
          const raw = world;
          marker = snap(s, raw, { exclude: ids, from: shift ? d.anchor : null, constrain: shift, free: e.altKey });
          const delta = sub(marker.p, d.anchor);
          const m = translation(delta.x, delta.y);
          const moved = new Map(d.originals.map((x) => [x.id, transformShape(x, m)]));
          store.preview({ ...s.doc, shapes: s.doc.shapes.map((x) => moved.get(x.id) ?? x) });
        } else {
          marker = snap(s, world, { exclude: [d.id], free: e.altKey, constrain: shift && !!d.grip.anchor, from: d.grip.anchor });
          const next = d.grip.drag(marker.p, e.altKey);
          store.preview({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === d.id ? next : x)) });
        }
        store.set({ cursor: marker.p });
        return;
      }
      if (drag?.kind === 'tune') {
        const node = tools.draft.nodes[drag.index];
        const to = snap(s, world, { free: e.altKey }).p;
        if (drag.part === 'node') node.p = to;
        else node.h = drag.part === 'out' ? sub(to, node.p) : sub(node.p, to);
        store.set({ cursor: null });
        return;
      }
      if (s.tool === 'extend') {
        marker = null;
        ghost = grab ? extrudeAt(screen, e)?.next ?? null : null;
        store.set({ cursor: world });
        return;
      }
      if (drag?.kind === 'node') {
        if (dist(screen, drag.screen) > 4) {
          const node = tools.draft.nodes[tools.draft.nodes.length - 1];
          node.h = sub(snap(s, world, { free: e.altKey, from: node.p, constrain: shift }).p, node.p);
          store.set({ cursor: null });
        }
        return;
      }
      if (s.tool === 'select' || s.tool === 'pan' || s.tool === 'fill' || s.tool === 'trim' || s.tool === 'fillet') {
        marker = null;
        store.set({ cursor: world });
        return;
      }
      marker = drawingSnap(screen, e);
      tools.trackSweep(marker.p);
      store.set({ cursor: marker.p });
    };

    const up = (e: PointerEvent) => {
      const screen = local(e);
      const was = pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; return; }
      if (!was || !drag) return;
      const d = drag;
      drag = null;
      const s = store.get();
      if (d.kind === 'pan' && d.tapDeselect) store.set({ selection: [] });
      if (d.kind === 'move' || d.kind === 'grip') { if (d.active) store.endGesture(); marker = null; }
      if (d.kind === 'box') {
        const a = toWorld(d.start, s), b = toWorld(screen, s);
        const box = boxOf([a, b]), crossing = screen.x < d.start.x;
        const inside = (p: Vec) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
        const edges = [v(box.x0, box.y0), v(box.x1, box.y0), v(box.x1, box.y1), v(box.x0, box.y1)];
        const picked = dist(d.start, screen) < 4 ? [] : s.doc.shapes.filter((x) => {
          if (!x.visible || x.locked) return false;
          const bb = shapeBox(x);
          if (!bb) return false;
          const contained = x.type !== 'xline' && inside(v(bb.x0, bb.y0)) && inside(v(bb.x1, bb.y1));
          if (contained || !crossing) return contained;
          if (x.type === 'text') return bb.x0 <= box.x1 && bb.x1 >= box.x0 && bb.y0 <= box.y1 && bb.y1 >= box.y0;
          return toPaths(x).some((p) => p.segs.some((g) => {
            const gb = bbox(g);
            if (gb.x0 > box.x1 || gb.x1 < box.x0 || gb.y0 > box.y1 || gb.y1 < box.y0) return false;
            return inside(nearest(g, mid(a, b)).p) || edges.some((p, i) => intersect({ k: 'L', a: p, b: edges[(i + 1) % 4] }, g).length > 0);
          }));
        }).map((x) => x.id);
        store.set({ selection: d.additive ? [...new Set([...s.selection, ...picked])] : picked });
      }
      // Either a second click, or one press-drag-release from the edge to the target.
      if (d.kind === 'extend' && (!d.picked || dist(screen, d.screen) > 12)) finishExtrude(screen, e);
      if (d.kind === 'draw') {
        const world = toWorld(screen, s);
        if (s.tool === 'fill') bucket(world);
        else if (s.tool === 'trim') doTrim(world);
        else if (s.tool === 'fillet') doFillet(world);
        else {
          const dragged = dist(screen, d.screen) > 12;
          // Press-drag-release draws two-point shapes in one motion.
          if (dragged && d.firstPoint && !['polyline', 'text', 'function'].includes(s.tool)) tools.addPoint(drawingSnap(d.screen, e).p);
          marker = drawingSnap(screen, e);
          tools.trackSweep(marker.p);
          tools.addPoint(marker.p);
        }
      }
      schedule();
    };

    const cancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = null;
      if (drag?.kind === 'move' || drag?.kind === 'grip') store.cancelGesture();
      drag = null;
      schedule();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.shiftKey && !e.ctrlKey) {
        const s = store.get();
        store.set({ view: { ...s.view, x: s.view.x - (e.deltaX || e.deltaY) * unit } });
      } else zoomAt(local(e), Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    const dbl = () => { if (store.get().tool === 'polyline' || store.get().tool === 'bezier') {
      // The second click of a double-click added a duplicate node; drop it.
      const n = tools.draft.nodes;
      if (n.length > 2 && dist(n[n.length - 1].p, n[n.length - 2].p) < 1e-9) n.pop();
      tools.finish();
    } };
    const key = (e: KeyboardEvent) => {
      shift = e.shiftKey;
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if (e.code === 'Space' && !typing) { spaceDown = e.type === 'keydown'; if (spaceDown) e.preventDefault(); }
      if (e.type === 'keydown' && e.key === 'Escape') {
        filletFirst = null;
        grab = null; ghost = null;
        if (drag?.kind === 'move' || drag?.kind === 'grip') { store.cancelGesture(); drag = null; }
      }
    };

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('dblclick', dbl);
    canvas.addEventListener('wheel', wheel, { passive: false });
    const noMenu = (e: Event) => e.preventDefault();
    canvas.addEventListener('contextmenu', noMenu);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    const observer = new ResizeObserver(schedule);
    observer.observe(canvas);
    const unsubscribe = store.subscribe(schedule);
    size.w = canvas.clientWidth; size.h = canvas.clientHeight;
    fitView();
    schedule();

    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('dblclick', dbl);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      observer.disconnect();
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="stage" aria-label="Drawing canvas" />;
}
