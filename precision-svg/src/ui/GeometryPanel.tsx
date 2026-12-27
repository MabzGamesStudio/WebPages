import { useRef } from 'react';
import { Vec, v, deg, rad, dist, angleOf, polar, sub, add, mid } from '../geom/vec';
import { Seg, length, arcThrough, line, cubic, arc, SubPath } from '../geom/segment';
import { compile } from '../geom/expr';
import type { Shape } from '../model/types';
import { polygonVertices, toPathShape, createShape, lineHeightOf } from '../model/shapes';
import * as store from '../model/store';
import { NumberField, TextField, Select, Check, Prefix } from './fields';
import { setSegment } from '../model/pathEdit';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
type Put = (patch: object) => void;

function Point({ label, p, onChange, k }: { label: string; p: Vec; onChange: (p: Vec) => void; k: string }) {
  return (
    <>
      <NumberField k={`${k}.x`} label={`${label} X`} value={p.x} onChange={(x) => onChange(v(x, p.y))} />
      <NumberField k={`${k}.y`} label={`${label} Y`} value={p.y} onChange={(y) => onChange(v(p.x, y))} />
    </>
  );
}

function LineFields({ s, put }: { s: Of<'line'>; put: Put }) {
  const l = dist(s.p1, s.p2), a = deg(angleOf(s.p1, s.p2));
  return (
    <>
      <Point k="p1" label="Start" p={s.p1} onChange={(p1) => put({ p1 })} />
      <Point k="p2" label="End" p={s.p2} onChange={(p2) => put({ p2 })} />
      <NumberField k="length" label="Length" min={1e-6} value={l} onChange={(n) => put({ p2: polar(s.p1, n, rad(a)) })} />
      <NumberField k="angle" label="Angle" unit="°" value={a} onChange={(n) => put({ p2: polar(s.p1, l, rad(n)) })} />
      <Point k="mid" label="Middle" p={mid(s.p1, s.p2)} onChange={(m) => {
        const d = sub(m, mid(s.p1, s.p2));
        put({ p1: add(s.p1, d), p2: add(s.p2, d) });
      }} />
    </>
  );
}

function CircleFields({ s, put }: { s: Of<'circle'>; put: Put }) {
  return (
    <>
      <Point k="c" label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField k="r" label="Radius" min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      <NumberField k="diameter" label="Diameter" min={1e-6} value={s.r * 2} onChange={(d) => put({ r: d / 2 })} />
      <NumberField k="circumference" label="Circumference" min={1e-6} value={2 * Math.PI * s.r} onChange={(n) => put({ r: n / (2 * Math.PI) })} />
      <NumberField k="area" label="Area" step={50} min={1e-6} value={Math.PI * s.r * s.r} onChange={(n) => put({ r: Math.sqrt(n / Math.PI) })} />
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
      <Point k="c" label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField k="r" label="Radius" min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      <NumberField k="arcLength" label="Arc length" min={1e-6} value={Math.abs(rad(s.sweep)) * s.r}
        onChange={(n) => put({ sweep: clampSweep((Math.sign(s.sweep) || 1) * deg(n / s.r)) })} />
      <NumberField k="start" label="Start angle" unit="°" value={s.start} onChange={(start) => put({ start })} />
      <NumberField k="endAngle" label="End angle" unit="°" value={s.start + s.sweep} onChange={(e) => put({ sweep: clampSweep(e - s.start) })} />
      <NumberField k="sweep" label="Sweep" unit="°" min={-360} max={360} value={s.sweep} onChange={(sweep) => put({ sweep })} />
      <NumberField k="chord" label="Chord" min={1e-6} max={s.r * 2} value={dist(a, b)}
        onChange={(n) => put({ sweep: (Math.sign(s.sweep) || 1) * deg(2 * Math.asin(n / (2 * s.r))) })} />
      <Point k="startPt" label="Start" p={a} onChange={(p) => through(p, b)} />
      <Point k="endPt" label="End" p={b} onChange={(q) => through(a, q)} />
    </>
  );
}

function PolygonFields({ s, put }: { s: Of<'polygon'>; put: Put }) {
  const n = s.sides, half = Math.PI / n;
  const verts = polygonVertices(s);
  return (
    <>
      <Point k="c" label="Center" p={s.c} onChange={(c) => put({ c })} />
      <NumberField k="sides" label={s.star ? 'Points' : 'Sides'} min={3} max={360} value={s.sides} onChange={(x) => put({ sides: Math.round(x) })} />
      <NumberField k="rotation" label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      <NumberField k="r" label={s.star ? 'Outer radius' : 'Circumradius'} min={1e-6} value={s.r} onChange={(r) => put({ r })} />
      {s.star ? <NumberField k="inner" label="Inner radius" min={0} value={s.inner} onChange={(inner) => put({ inner })} /> : (
        <>
          <NumberField k="apothem" label="Apothem" min={1e-6} value={s.r * Math.cos(half)} onChange={(a) => put({ r: a / Math.cos(half) })} />
          <NumberField k="side" label="Side length" min={1e-6} value={2 * s.r * Math.sin(half)} onChange={(l) => put({ r: l / (2 * Math.sin(half)) })} />
        </>
      )}
      <NumberField k="corner" label="Corner radius" min={0} value={s.corner} onChange={(corner) => put({ corner })} />
      <NumberField k="v1.x" label="Vertex 1 X" value={verts[0].x} onChange={(x) => put({ c: v(s.c.x + x - verts[0].x, s.c.y) })} />
      <NumberField k="v1.y" label="Vertex 1 Y" value={verts[0].y} onChange={(y) => put({ c: v(s.c.x, s.c.y + y - verts[0].y) })} />
    </>
  );
}

const MAX_SEGMENTS = 60;

function PathFields({ s, put }: { s: Of<'path'>; put: Put }) {
  const total = s.paths.reduce((n, p) => n + p.segs.length, 0);
  const change = (i: number, j: number, next: Seg) => put({ paths: setSegment(s.paths, i, j, next) });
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
              <Prefix value={`seg:${i}:${j}:`}>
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
                  <Point k="p0" label="Start" p={g.p0} onChange={(p) => change(i, j, cubic(p, add(g.p1, sub(p, g.p0)), g.p2, g.p3))} />
                  <Point k="p1" label="Handle 1" p={g.p1} onChange={(p) => change(i, j, { ...g, p1: p })} />
                  <NumberField k="h1Length" label="H1 length" min={0} value={dist(g.p0, g.p1)} onChange={(n) => change(i, j, { ...g, p1: polar(g.p0, n, angleOf(g.p0, g.p1)) })} />
                  <NumberField k="h1Angle" label="H1 angle" unit="°" value={deg(angleOf(g.p0, g.p1))} onChange={(n) => change(i, j, { ...g, p1: polar(g.p0, dist(g.p0, g.p1), rad(n)) })} />
                  <Point k="p2" label="Handle 2" p={g.p2} onChange={(p) => change(i, j, { ...g, p2: p })} />
                  <NumberField k="h2Length" label="H2 length" min={0} value={dist(g.p3, g.p2)} onChange={(n) => change(i, j, { ...g, p2: polar(g.p3, n, angleOf(g.p3, g.p2)) })} />
                  <NumberField k="h2Angle" label="H2 angle" unit="°" value={deg(angleOf(g.p3, g.p2))} onChange={(n) => change(i, j, { ...g, p2: polar(g.p3, dist(g.p3, g.p2), rad(n)) })} />
                  <Point k="p3" label="End" p={g.p3} onChange={(p) => change(i, j, cubic(g.p0, g.p1, add(g.p2, sub(p, g.p3)), p))} />
                </>
              )}
              </Prefix>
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
      <Select k="mode" label="Kind" value={s.mode} onChange={(mode) => put({ mode })}
        options={[['cartesian', 'y = f(x)'], ['polar', 'r = f(t)'], ['parametric', 'x(t), y(t)']]} />
      <Select label="Preset" value="" onChange={(k) => k && put(PRESETS[k])} options={[['', 'Choose…'], ...Object.keys(PRESETS).map((k): [string, string] => [k, k])]} />
      {s.mode === 'parametric' && <TextField k="exprX" label="x(t)" value={s.exprX} validate={valid} onChange={(exprX) => put({ exprX })} />}
      <TextField k="exprY" label={s.mode === 'cartesian' ? 'f(x)' : s.mode === 'polar' ? 'r(t)' : 'y(t)'} value={s.exprY} validate={valid} onChange={(exprY) => put({ exprY })} />
      <NumberField k="t0" label="From" value={s.t0} onChange={(t0) => put({ t0 })} />
      <NumberField k="t1" label="To" value={s.t1} onChange={(t1) => put({ t1 })} />
      <Point k="origin" label="Origin" p={s.origin} onChange={(origin) => put({ origin })} />
      <NumberField k="scale" label="Scale" min={1e-6} value={s.scale} onChange={(scale) => put({ scale })} />
      <NumberField k="samples" label="Samples" min={2} max={2000} value={s.samples} onChange={(samples) => put({ samples: Math.round(samples) })} />
      <Check k="closed" label="Close outline" checked={s.closed} onChange={(closed) => put({ closed })} />
    </>
  );
}

/** Keep hand kerning for letter pairs that survive a text edit. */
function keepPairs(before: string, after: string, pairs?: number[][]) {
  if (!pairs) return pairs;
  const old = before.split('\n').map((l) => [...l]);
  return after.split('\n').map((l, n) => {
    const chars = [...l];
    return chars.slice(1).map((c, i) => (old[n]?.[i] === chars[i] && old[n]?.[i + 1] === c ? pairs[n]?.[i] ?? 0 : 0));
  });
}

/** Spacing for each line, and for each pair of letters within it. */
function LineKerning({ s, put }: { s: Of<'text'>; put: Put }) {
  return (
    <>
      {s.text.split('\n').map((row, n) => {
        const chars = [...row];
        const setList = (list: number[], i: number, value: number, size: number) =>
          Array.from({ length: Math.max(size, list.length) }, (_, j) => (j === i ? value : list[j] ?? 0));
        const rows = s.text.split('\n').length;
        return (
          <details className="seg" key={n}>
            <summary>Line {n + 1} kerning <em>{row.slice(0, 16)}</em></summary>
            <div className="grid">
              <NumberField k={`tracking.${n}`} step={0.25} label="Whole line" value={s.tracking?.[n] ?? 0}
                onChange={(x) => put({ tracking: setList(s.tracking ?? [], n, x, rows) })} />
              {chars.slice(0, 80).slice(1).map((c, i) => (
                <NumberField key={i} k={`pairs.${n}.${i}`} step={0.25} label={`${chars[i]} | ${c}`} value={s.pairs?.[n]?.[i] ?? 0}
                  onChange={(x) => {
                    const pairs = Array.from({ length: rows }, (_, j) => s.pairs?.[j] ?? []);
                    pairs[n] = setList(pairs[n], i, x, chars.length - 1);
                    put({ pairs });
                  }} />
              ))}
            </div>
          </details>
        );
      })}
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
      const paths: SubPath[] = [];
      s.text.split('\n').forEach((row, n) => {
      const glyphs = font.stringToGlyphs(row);
      const advance = (i: number) => (glyphs[i].advanceWidth ?? 0) * scale
        + (i < glyphs.length - 1
          ? (s.kerning === false ? 0 : font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale) + s.spacing + (s.tracking?.[n] ?? 0) + (s.pairs?.[n]?.[i] ?? 0)
          : 0);
      const width = glyphs.reduce((sum, _, i) => sum + advance(i), 0);
      let x = s.p.x - (s.anchor === 'middle' ? width / 2 : s.anchor === 'end' ? width : 0);
      const y = s.p.y + n * lineHeightOf(s);
      glyphs.forEach((glyph, i) => {
        let segs: Seg[] = [], cur = v(0, 0), start = v(0, 0);
        const flush = () => { if (segs.length) paths.push({ segs, closed: true }); segs = []; };
        for (const c of glyph.getPath(x, y, s.size).commands) {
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
      <TextField k="text" label="Text (Enter for a new line)" value={s.text} multiline onChange={(text) => put({ text, pairs: keepPairs(s.text, text, s.pairs) })} />
      <TextField k="font" label="Font family" value={s.font} onChange={(font) => put({ font })} />
      <Select label="Quick font" value="" onChange={(font) => font && put({ font })} options={[
        ['', 'Choose…'], ['Helvetica, Arial, sans-serif', 'Helvetica'], ['Georgia, serif', 'Georgia'], ["'Times New Roman', serif", 'Times'],
        ["'Courier New', monospace", 'Courier'], ["Futura, 'Century Gothic', sans-serif", 'Futura'], ["Impact, sans-serif", 'Impact'], ['system-ui, sans-serif', 'System'],
      ]} />
      <Point k="p" label="Anchor" p={s.p} onChange={(p) => put({ p })} />
      <NumberField k="size" label="Size" min={0.1} value={s.size} onChange={(size) => put({ size })} />
      <NumberField k="weight" label="Weight" min={100} max={900} value={s.weight} onChange={(w) => put({ weight: Math.round(w / 100) * 100 })} />
      <NumberField k="spacing" label="Letter spacing" value={s.spacing} onChange={(spacing) => put({ spacing })} />
      <NumberField k="lineHeight" step={0.01} label="Line spacing" unit="× size" min={0.1} value={s.lineHeight ?? 1.2} onChange={(lineHeight) => put({ lineHeight })} />
      <NumberField k="rotation" label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      <Check k="kerning" label="Font kerning" checked={s.kerning !== false} onChange={(kerning) => put({ kerning })} />
      <LineKerning s={s} put={put} />
      <Select k="anchor" label="Align" value={s.anchor} onChange={(anchor) => put({ anchor })} options={[['start', 'Left'], ['middle', 'Center'], ['end', 'Right']]} />
      <Check k="italic" label="Italic" checked={s.italic} onChange={(italic) => put({ italic })} />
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
        <Point k="p" label="Through" p={s.p} onChange={(p) => put({ p })} />
        <NumberField k="angle" label="Angle" unit="°" value={s.angle} onChange={(angle) => put({ angle })} />
      </>
    );
    case 'circle': return <CircleFields s={s} put={put} />;
    case 'arc': return <ArcFields s={s} put={put} />;
    case 'ellipse': return (
      <>
        <Point k="c" label="Center" p={s.c} onChange={(c) => put({ c })} />
        <NumberField k="rx" label="Radius X" min={1e-6} value={s.rx} onChange={(rx) => put({ rx })} />
        <NumberField k="ry" label="Radius Y" min={1e-6} value={s.ry} onChange={(ry) => put({ ry })} />
        <NumberField k="rotation" label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
      </>
    );
    case 'rect': return (
      <>
        <Point k="c" label="Center" p={s.c} onChange={(c) => put({ c })} />
        <NumberField k="left" label="Left" value={s.c.x - s.w / 2} onChange={(x) => put({ c: v(x + s.w / 2, s.c.y) })} />
        <NumberField k="top" label="Top" value={s.c.y - s.h / 2} onChange={(y) => put({ c: v(s.c.x, y + s.h / 2) })} />
        <NumberField k="w" label="Width" min={1e-6} value={s.w} onChange={(w) => put({ w })} />
        <NumberField k="h" label="Height" min={1e-6} value={s.h} onChange={(h) => put({ h })} />
        <NumberField k="radius" label="Corner radius" min={0} value={s.radius} onChange={(radius) => put({ radius })} />
        <NumberField k="rotation" label="Rotation" unit="°" value={s.rotation} onChange={(rotation) => put({ rotation })} />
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
