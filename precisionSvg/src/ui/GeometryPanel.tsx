import { useRef } from 'react';
import { Vec, v, deg, rad, dist, angleOf, polar, sub, add, mid } from '../geom/vec';
import { Seg, startOf, endOf, length, arcThrough, line, cubic, arc, SubPath } from '../geom/segment';
import { compile } from '../geom/expr';
import type { Shape } from '../model/types';
import { polygonVertices, toPathShape, createShape } from '../model/shapes';
import * as store from '../model/store';
import { NumberField, TextField, Select, Check } from './fields';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
type Put = (patch: object) => void;

function Point({ label, p, onChange }: { label: string; p: Vec; onChange: (p: Vec) => void }) {
  return (
    <>
      <NumberField label={`${label} X`} value={p.x} onChange={(x) => onChange(v(x, p.y))} />
      <NumberField label={`${label} Y`} value={p.y} onChange={(y) => onChange(v(p.x, y))} />
    </>
  );
}

function LineFields({ s, put }: { s: Of<'line'>; put: Put }) {
  const l = dist(s.p1, s.p2), a = deg(angleOf(s.p1, s.p2));
  return (
    <>
      <Point label="Start" p={s.p1} onChange={(p1) => put({ p1 })} />
      <Point label="End" p={s.p2} onChange={(p2) => put({ p2 })} />
      <NumberField label="Length" min={1e-6} value={l} onChange={(n) => put({ p2: polar(s.p1, n, rad(a)) })} />
      <NumberField label="Angle" unit="°" value={a} onChange={(n) => put({ p2: polar(s.p1, l, rad(n)) })} />
      <Point label="Middle" p={mid(s.p1, s.p2)} onChange={(m) => {
        const d = sub(m, mid(s.p1, s.p2));
        put({ p1: add(s.p1, d), p2: add(s.p2, d) });
      }} />
    </>
  );
}

function CircleFields({ s, put }: { s: Of<'circle'>; put: Put }) {
  return (
    <>
      <Point label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField label="Radius" min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      <NumberField label="Diameter" min={1e-6} value={s.r * 2} onChange={(d) => put({ r: d / 2 })} />
      <NumberField label="Circumference" min={1e-6} value={2 * Math.PI * s.r} onChange={(n) => put({ r: n / (2 * Math.PI) })} />
      <NumberField label="Area" min={1e-6} value={Math.PI * s.r * s.r} onChange={(n) => put({ r: Math.sqrt(n / Math.PI) })} />
    </>
  );
}

function ArcFields({ s, put }: { s: Of<'arc'>; put: Put }) {
  const a = polar(s.c, s.r, rad(s.start)), b = polar(s.c, s.r, rad(s.start + s.sweep));
  // Moving an endpoint keeps the other end and the arc's midpoint direction sensible.
  const through = (p: Vec, q: Vec) => {
    const g = arcThrough(p, polar(s.c, s.r, rad(s.start + s.sweep / 2)), q);
    if (g) put({ c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da) });
  };
  const clampSweep = (n: number) => Math.max(-360, Math.min(360, n));
  return (
    <>
      <Point label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField label="Radius" min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      <NumberField label="Arc length" min={1e-6} value={Math.abs(rad(s.sweep)) * s.r}
        onChange={(n) => put({ sweep: clampSweep((Math.sign(s.sweep) || 1) * deg(n / s.r)) })} />
      <NumberField label="Start angle" unit="°" value={s.start} onChange={(start) => put({ start })} />
      <NumberField label="End angle" unit="°" value={s.start + s.sweep} onChange={(e) => put({ sweep: clampSweep(e - s.start) })} />
      <NumberField label="Sweep" unit="°" min={-360} max={360} value={s.sweep} onChange={(sweep) => put({ sweep })} />
      <NumberField label="Chord" min={1e-6} max={s.r * 2} value={dist(a, b)}
        onChange={(n) => put({ sweep: (Math.sign(s.sweep) || 1) * deg(2 * Math.asin(n / (2 * s.r))) })} />
      <Point label="Start" p={a} onChange={(p) => through(p, b)} />
      <Point label="End" p={b} onChange={(q) => through(a, q)} />
    </>
  );
}

function PolygonFields({ s, put }: { s: Of<'polygon'>; put: Put }) {
  const n = s.sides, half = Math.PI / n;
  const verts = polygonVertices(s);
  return (
    <>
      <Point label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField label={s.star ? 'Points' : 'Sides'} min={3} max={360} value={s.sides} onChange={(x) => put({ sides: Math.round(x) })} />
      <NumberField label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      <NumberField label={s.star ? 'Outer radius' : 'Circumradius'} min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      {s.star ? <NumberField label="Inner radius" min={0} value={s.inner} onChange={(inner) => put({ inner })} /> : (
        <>
          <NumberField label="Apothem" min={1e-6} value={s.r * Math.cos(half)} onChange={(a) => put({ r: a / Math.cos(half) })} />
          <NumberField label="Side length" min={1e-6} value={2 * s.r * Math.sin(half)} onChange={(l) => put({ r: l / (2 * Math.sin(half)) })} />
        </>
      )}
      <NumberField label="Corner radius" min={0} value={s.corner} onChange={(corner) => put({ corner })} />
      <NumberField label="Vertex 1 X" value={verts[0].x} onChange={(x) => put({ c: v(s.c.x + x - verts[0].x, s.c.y) })} />
      <NumberField label="Vertex 1 Y" value={verts[0].y} onChange={(y) => put({ c: v(s.c.x, s.c.y + y - verts[0].y) })} />
    </>
  );
}

const MAX_SEGMENTS = 60;

function PathFields({ s, put }: { s: Of<'path'>; put: Put }) {
  const total = s.paths.reduce((n, p) => n + p.segs.length, 0);
  /** Change one segment; neighbours that shared a moved endpoint follow it. */
  const change = (i: number, j: number, next: Seg) => {
    const paths: SubPath[] = s.paths.map((path, a) => {
      if (a !== i) return path;
      const old = path.segs[j], segs = [...path.segs];
      segs[j] = next;
      const n = segs.length;
      const follow = (k: number, end: 'start' | 'end', from: Vec, to: Vec) => {
        if (k === j || dist(from, to) < 1e-12) return;
        const g = segs[k], at = end === 'start' ? startOf(g) : endOf(g);
        if (dist(at, from) > 1e-6) return;
        const d = sub(to, from);
        if (g.k === 'L') segs[k] = end === 'start' ? line(to, g.b) : line(g.a, to);
        else if (g.k === 'C') segs[k] = end === 'start' ? cubic(to, add(g.p1, d), g.p2, g.p3) : cubic(g.p0, g.p1, add(g.p2, d), to);
        else segs[k] = arcThrough(end === 'start' ? to : startOf(g), polar(g.c, g.r, g.a0 + g.da / 2), end === 'start' ? endOf(g) : to) ?? g;
      };
      if (j > 0 || path.closed) follow((j - 1 + n) % n, 'end', startOf(old), startOf(next));
      if (j < n - 1 || path.closed) follow((j + 1) % n, 'start', endOf(old), endOf(next));
      return { ...path, segs };
    });
    put({ paths });
  };
  let shown = 0;
  return (
    <>
      <p className="note">{s.paths.length} subpath{s.paths.length === 1 ? '' : 's'}, {total} segments. Editing an endpoint moves its neighbour too.</p>
      {s.paths.map((path, i) => path.segs.map((g, j) => {
        if (shown++ >= MAX_SEGMENTS) return null;
        const name = g.k === 'L' ? 'Line' : g.k === 'A' ? 'Arc' : 'Bézier';
        return (
          <details key={`${i}-${j}`} className="seg">
            <summary>{i + 1}.{j + 1} {name} <em>{length(g).toFixed(2)}</em></summary>
            <div className="grid">
              {g.k === 'L' && <LineFields s={{ ...s, type: 'line', p1: g.a, p2: g.b }} put={(x) => {
                const n = { p1: g.a, p2: g.b, ...x } as { p1: Vec; p2: Vec };
                change(i, j, line(n.p1, n.p2));
              }} />}
              {g.k === 'A' && <ArcFields s={{ ...s, type: 'arc', c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da) }} put={(x) => {
                const n = { c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da), ...x } as { c: Vec; r: number; start: number; sweep: number };
                change(i, j, arc(n.c, n.r, rad(n.start), rad(n.sweep)));
              }} />}
              {g.k === 'C' && (
                <>
                  <Point label="Start" p={g.p0} onChange={(p) => change(i, j, cubic(p, add(g.p1, sub(p, g.p0)), g.p2, g.p3))} />
                  <Point label="Handle 1" p={g.p1} onChange={(p) => change(i, j, { ...g, p1: p })} />
                  <NumberField label="H1 length" min={0} value={dist(g.p0, g.p1)} onChange={(n) => change(i, j, { ...g, p1: polar(g.p0, n, angleOf(g.p0, g.p1)) })} />
                  <NumberField label="H1 angle" unit="°" value={deg(angleOf(g.p0, g.p1))} onChange={(n) => change(i, j, { ...g, p1: polar(g.p0, dist(g.p0, g.p1), rad(n)) })} />
                  <Point label="Handle 2" p={g.p2} onChange={(p) => change(i, j, { ...g, p2: p })} />
                  <NumberField label="H2 length" min={0} value={dist(g.p3, g.p2)} onChange={(n) => change(i, j, { ...g, p2: polar(g.p3, n, angleOf(g.p3, g.p2)) })} />
                  <NumberField label="H2 angle" unit="°" value={deg(angleOf(g.p3, g.p2))} onChange={(n) => change(i, j, { ...g, p2: polar(g.p3, dist(g.p3, g.p2), rad(n)) })} />
                  <Point label="End" p={g.p3} onChange={(p) => change(i, j, cubic(g.p0, g.p1, add(g.p2, sub(p, g.p3)), p))} />
                </>
              )}
            </div>
          </details>
        );
      }))}
      {total > MAX_SEGMENTS && <p className="note">Showing the first {MAX_SEGMENTS} segments. Explode the path to edit the rest.</p>}
    </>
  );
}

const PRESETS: Record<string, Partial<Of<'function'>>> = {
  sine: { mode: 'cartesian', exprY: 'sin(x)', t0: -2 * Math.PI, t1: 2 * Math.PI, closed: false },
  parabola: { mode: 'cartesian', exprY: 'x^2/4', t0: -4, t1: 4, closed: false },
  'golden spiral': { mode: 'polar', exprY: '0.1*phi^(2t/pi)', t0: 0, t1: 4 * Math.PI, closed: false, samples: 200 },
  rose: { mode: 'polar', exprY: '3cos(3t)', t0: 0, t1: Math.PI, closed: true, samples: 120 },
  heart: { mode: 'parametric', exprX: '16sin(t)^3/5', exprY: '(13cos(t)-5cos(2t)-2cos(3t)-cos(4t))/5', t0: 0, t1: 2 * Math.PI, closed: true, samples: 120 },
  superellipse: { mode: 'parametric', exprX: '4sign(cos(t))abs(cos(t))^0.5', exprY: '4sign(sin(t))abs(sin(t))^0.5', t0: 0, t1: 2 * Math.PI, closed: true, samples: 240 },
};

const valid = (src: string) => { try { compile(src, ['x', 't']); return true; } catch { return false; } };

function FunctionFields({ s, put }: { s: Of<'function'>; put: Put }) {
  return (
    <>
      <Select label="Kind" value={s.mode} onChange={(mode) => put({ mode })}
        options={[['cartesian', 'y = f(x)'], ['polar', 'r = f(t)'], ['parametric', 'x(t), y(t)']]} />
      <Select label="Preset" value="" onChange={(k) => k && put(PRESETS[k])} options={[['', 'Choose…'], ...Object.keys(PRESETS).map((k): [string, string] => [k, k])]} />
      {s.mode === 'parametric' && <TextField label="x(t)" value={s.exprX} validate={valid} onChange={(exprX) => put({ exprX })} />}
      <TextField label={s.mode === 'cartesian' ? 'f(x)' : s.mode === 'polar' ? 'r(t)' : 'y(t)'} value={s.exprY} validate={valid} onChange={(exprY) => put({ exprY })} />
      <NumberField label="From" value={s.t0} onChange={(t0) => put({ t0 })} />
      <NumberField label="To" value={s.t1} onChange={(t1) => put({ t1 })} />
      <Point label="Origin" p={s.origin} onChange={(origin) => put({ origin })} />
      <NumberField label="Scale" min={1e-6} value={s.scale} onChange={(scale) => put({ scale })} />
      <NumberField label="Samples" min={2} max={2000} value={s.samples} onChange={(samples) => put({ samples: Math.round(samples) })} />
      <Check label="Close outline" checked={s.closed} onChange={(closed) => put({ closed })} />
    </>
  );
}

function TextFields({ s, put }: { s: Of<'text'>; put: Put }) {
  const fontInput = useRef<HTMLInputElement>(null);
  /** Turn text into exact Bézier outlines using a font file the user supplies. */
  const outline = async (file: File) => {
    try {
      const { parse } = await import('opentype.js');
      const font = parse(await file.arrayBuffer());
      const scale = s.size / font.unitsPerEm;
      const glyphs = font.stringToGlyphs(s.text);
      const advance = (i: number) => (glyphs[i].advanceWidth ?? 0) * scale
        + (i < glyphs.length - 1 ? font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + s.spacing : 0);
      const width = glyphs.reduce((n, _, i) => n + advance(i), 0);
      let x = s.p.x - (s.anchor === 'middle' ? width / 2 : s.anchor === 'end' ? width : 0);
      const paths: SubPath[] = [];
      glyphs.forEach((glyph, i) => {
        let segs: Seg[] = [], cur = v(0, 0), start = v(0, 0);
        const flush = () => { if (segs.length) paths.push({ segs, closed: true }); segs = []; };
        for (const c of glyph.getPath(x, s.p.y, s.size).commands) {
          if (c.type === 'M') { flush(); cur = start = v(c.x, c.y); }
          else if (c.type === 'L') { const p = v(c.x, c.y); if (dist(cur, p) > 1e-9) segs.push(line(cur, p)); cur = p; }
          else if (c.type === 'Q') {
            const q = v(c.x1, c.y1), p = v(c.x, c.y);
            segs.push(cubic(cur, v(cur.x + (2 / 3) * (q.x - cur.x), cur.y + (2 / 3) * (q.y - cur.y)), v(p.x + (2 / 3) * (q.x - p.x), p.y + (2 / 3) * (q.y - p.y)), p));
            cur = p;
          } else if (c.type === 'C') { const p = v(c.x, c.y); segs.push(cubic(cur, v(c.x1, c.y1), v(c.x2, c.y2), p)); cur = p; }
          else { if (dist(cur, start) > 1e-9) segs.push(line(cur, start)); cur = start; flush(); }
        }
        flush();
        x += advance(i);
      });
      if (!paths.length) throw new Error('empty');
      const made = createShape({ type: 'path', paths }, { fills: s.fills, stroke: s.stroke });
      made.name = `${s.text} outlines`;
      made.opacity = s.opacity;
      const turned = s.rotation ? (await import('../model/shapes')).transformShape(made, (await import('../geom/matrix')).rotation(rad(s.rotation), s.p)) : made;
      store.replaceShapes([s.id], [turned]);
    } catch {
      store.notify('That font could not be read. Use a .ttf, .otf or .woff file.');
    }
  };
  return (
    <>
      <TextField label="Text" value={s.text} multiline onChange={(text) => put({ text: text.replace(/\n/g, ' ') })} />
      <TextField label="Font family" value={s.font} onChange={(font) => put({ font })} />
      <Select label="Quick font" value="" onChange={(font) => font && put({ font })} options={[
        ['', 'Choose…'], ['Helvetica, Arial, sans-serif', 'Helvetica'], ['Georgia, serif', 'Georgia'], ["'Times New Roman', serif", 'Times'],
        ["'Courier New', monospace", 'Courier'], ["Futura, 'Century Gothic', sans-serif", 'Futura'], ["Impact, sans-serif", 'Impact'], ['system-ui, sans-serif', 'System'],
      ]} />
      <Point label="Anchor" p={s.p} onChange={(p) => put({ p })} />
      <NumberField label="Size" min={0.1} value={s.size} onChange={(size) => put({ size })} />
      <NumberField label="Weight" min={100} max={900} value={s.weight} onChange={(w) => put({ weight: Math.round(w / 100) * 100 })} />
      <NumberField label="Letter spacing" value={s.spacing} onChange={(spacing) => put({ spacing })} />
      <NumberField label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      <Select label="Align" value={s.anchor} onChange={(anchor) => put({ anchor })} options={[['start', 'Left'], ['middle', 'Center'], ['end', 'Right']]} />
      <Check label="Italic" checked={s.italic} onChange={(italic) => put({ italic })} />
      <button className="wide" onClick={() => fontInput.current?.click()}>Convert to outlines (choose font file)…</button>
      <input ref={fontInput} type="file" accept=".ttf,.otf,.woff" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void outline(f); }} />
    </>
  );
}

export default function GeometryPanel({ s }: { s: Shape }) {
  const put: Put = (patch) => store.updateShapes([s.id], (x) => ({ ...x, ...patch }) as Shape);
  switch (s.type) {
    case 'line': return <LineFields s={s} put={put} />;
    case 'xline': return (
      <>
        <Point label="Through" p={s.p} onChange={(p) => put({ p })} />
        <NumberField label="Angle" unit="°" value={s.angle} onChange={(angle) => put({ angle })} />
      </>
    );
    case 'circle': return <CircleFields s={s} put={put} />;
    case 'arc': return <ArcFields s={s} put={put} />;
    case 'ellipse': return (
      <>
        <Point label="Center" p={s.c} onChange={(c) => put({ c })} />
        <NumberField label="Radius X" min={1e-6} value={s.rx} onChange={(rx) => put({ rx })} />
        <NumberField label="Radius Y" min={1e-6} value={s.ry} onChange={(ry) => put({ ry })} />
        <NumberField label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      </>
    );
    case 'rect': return (
      <>
        <Point label="Center" p={s.c} onChange={(c) => put({ c })} />
        <NumberField label="Left" value={s.c.x - s.w / 2} onChange={(x) => put({ c: v(x + s.w / 2, s.c.y) })} />
        <NumberField label="Top" value={s.c.y - s.h / 2} onChange={(y) => put({ c: v(s.c.x, y + s.h / 2) })} />
        <NumberField label="Width" min={1e-6} value={s.w} onChange={(w) => put({ w })} />
        <NumberField label="Height" min={1e-6} value={s.h} onChange={(h) => put({ h })} />
        <NumberField label="Corner radius" min={0} value={s.radius} onChange={(radius) => put({ radius })} />
        <NumberField label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      </>
    );
    case 'polygon': return <PolygonFields s={s} put={put} />;
    case 'path': return <PathFields s={s} put={put} />;
    case 'function': return (
      <>
        <FunctionFields s={s} put={put} />
        <button className="wide" onClick={() => store.replaceShapes([s.id], [toPathShape(s)])}>Convert to editable Béziers</button>
      </>
    );
    case 'text': return <TextFields s={s} put={put} />;
  }
}
