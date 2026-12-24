import { useState } from 'react';
import { v } from '../geom/vec';
import { useStore } from '../model/store';
import * as store from '../model/store';
import type { Shape } from '../model/types';
import { measure, TYPE_NAMES } from '../model/shapes';
import { linearArray, polarArray } from '../model/ops';
import { fmt } from '../io/svgExport';
import GeometryPanel from './GeometryPanel';
import StylePanel from './StylePanel';
import { NumberField, TextField, Check, Color, Section } from './fields';
import * as act from './actions';

function Arrange({ shapes }: { shapes: Shape[] }) {
  const box = act.selectionBox(shapes);
  const artboard = useStore((s) => s.doc.artboard);
  const [dx, setDx] = useState(32), [dy, setDy] = useState(0);
  const [angle, setAngle] = useState(45);
  const [factor, setFactor] = useState(1.5);
  const [strokes, setStrokes] = useState(true);
  const [count, setCount] = useState(6);
  const [sweep, setSweep] = useState(360);
  const [pivot, setPivot] = useState<{ x: number; y: number } | null>(null);
  if (!box) return null;
  const c = act.boxCenter(box);
  const p = pivot ?? c;
  return (
    <>
      <Section title="Bounds" open={false}>
        <NumberField label="X" value={box.x0} onChange={(x) => act.move(x - box.x0, 0)} />
        <NumberField label="Y" value={box.y0} onChange={(y) => act.move(0, y - box.y0)} />
        <NumberField label="Width" min={1e-6} value={box.x1 - box.x0} onChange={(w) => box.x1 > box.x0 && act.scaleBy(w / (box.x1 - box.x0), v(box.x0, box.y0), false)} />
        <NumberField label="Height" min={1e-6} value={box.y1 - box.y0} onChange={(h) => box.y1 > box.y0 && act.scaleBy(h / (box.y1 - box.y0), v(box.x0, box.y0), false)} />
      </Section>
      <Section title="Transform and array" open={false}>
        <p className="note">Pivot for rotate, scale, mirror and polar array.</p>
        <NumberField label="Pivot X" value={p.x} onChange={(x) => setPivot({ x, y: p.y })} />
        <NumberField label="Pivot Y" value={p.y} onChange={(y) => setPivot({ x: p.x, y })} />
        <button onClick={() => setPivot(null)}>Selection center</button>
        <button onClick={() => setPivot({ x: artboard.width / 2, y: artboard.height / 2 })}>Artboard center</button>
        <NumberField label="ΔX" value={dx} onChange={setDx} />
        <NumberField label="ΔY" value={dy} onChange={setDy} />
        <button onClick={() => act.move(dx, dy)}>Move</button>
        <button onClick={() => act.move(dx, dy, true)}>Move a copy</button>
        <NumberField label="Angle" unit="°" value={angle} onChange={setAngle} />
        <NumberField label="Scale ×" min={1e-6} value={factor} onChange={setFactor} />
        <button onClick={() => act.rotateBy(angle, p)}>Rotate</button>
        <button onClick={() => act.scaleBy(factor, p, strokes)}>Scale</button>
        <button onClick={() => act.rotateBy(angle, p, true)}>Rotate a copy</button>
        <Check label="Scale line widths" checked={strokes} onChange={setStrokes} />
        <button onClick={() => act.flip('h', p)}>Mirror ↔</button>
        <button onClick={() => act.flip('v', p)}>Mirror ↕</button>
        <button onClick={() => act.flip('h', p, true)}>Mirrored copy ↔</button>
        <button onClick={() => act.flip('v', p, true)}>Mirrored copy ↕</button>
        <NumberField label="Array count" min={2} max={500} value={count} onChange={(n) => setCount(Math.round(n))} />
        <NumberField label="Polar span" unit="°" min={-360} max={360} value={sweep} onChange={setSweep} />
        <button onClick={() => store.addShapes(polarArray(shapes, count, p, sweep))}>Polar array</button>
        <button onClick={() => store.addShapes(linearArray(shapes, count, dx, dy))}>Linear array (ΔX, ΔY)</button>
      </Section>
      <Section title="Align" open={false}>
        {([['left', 'Left'], ['right', 'Right'], ['centerX', 'Center ↔'], ['centerY', 'Center ↕'], ['top', 'Top'], ['bottom', 'Bottom']] as const)
          .map(([k, name]) => <button key={k} onClick={() => act.align(k)}>{name}</button>)}
        <button onClick={() => act.distribute('x')}>Distribute ↔</button>
        <button onClick={() => act.distribute('y')}>Distribute ↕</button>
      </Section>
    </>
  );
}

function DocumentPanel() {
  const doc = useStore((s) => s.doc);
  const settings = useStore((s) => s.settings);
  const style = useStore((s) => s.style);
  const board = (patch: Partial<typeof doc.artboard>) => store.commit({ ...doc, artboard: { ...doc.artboard, ...patch } });
  const set = (patch: Partial<typeof settings>) => store.set({ settings: { ...settings, ...patch } });
  return (
    <>
      <Section title="Artboard">
        <NumberField label="Width" min={1} max={20000} value={doc.artboard.width} onChange={(width) => board({ width })} />
        <NumberField label="Height" min={1} max={20000} value={doc.artboard.height} onChange={(height) => board({ height })} />
        <Check label="Transparent background" checked={doc.artboard.transparent} onChange={(transparent) => board({ transparent })} />
        <Color label="Background" value={doc.artboard.background} onChange={(background) => board({ background, transparent: false })} />
      </Section>
      <Section title="Grid and snapping">
        <NumberField label="Grid size" min={0.001} value={settings.gridSize} onChange={(gridSize) => set({ gridSize })} />
        <NumberField label="Major every" min={1} max={20} value={settings.gridMajor} onChange={(n) => set({ gridMajor: Math.round(n) })} />
        <Check label="Show grid (G)" checked={settings.gridVisible} onChange={(gridVisible) => set({ gridVisible })} />
        <Check label="Grid snap (S)" checked={settings.gridSnap} onChange={(gridSnap) => set({ gridSnap })} />
        <Check label="Object snap (O)" checked={settings.objectSnap} onChange={(objectSnap) => set({ objectSnap })} />
        <Check label="Rulers" checked={settings.rulers} onChange={(rulers) => set({ rulers })} />
        {(Object.keys(settings.snaps) as (keyof typeof settings.snaps)[]).map((k) => (
          <Check key={k} label={{ end: 'Endpoint', mid: 'Midpoint', center: 'Center', quad: 'Quadrant', intersection: 'Intersection', tangent: 'Tangent', perpendicular: 'Perpendicular', nearest: 'On curve' }[k]}
            checked={settings.snaps[k]} onChange={(on) => set({ snaps: { ...settings.snaps, [k]: on } })} />
        ))}
        <NumberField label="Angle step (Shift)" unit="°" min={0.1} max={180} value={settings.angleStep} onChange={(angleStep) => set({ angleStep })} />
        <NumberField label="Decimals shown" min={0} max={8} value={settings.precision} onChange={(n) => set({ precision: Math.round(n) })} />
      </Section>
      <p className="heading">Style for new objects</p>
      <Check label="Draw as construction geometry (X)" checked={style.construction} onChange={(construction) => store.set({ style: { ...style, construction } })} />
      <StylePanel fills={style.fills} stroke={style.stroke} onFills={(fills) => store.set({ style: { ...style, fills } })} onStroke={(stroke) => store.set({ style: { ...style, stroke } })} />
    </>
  );
}

export default function Inspector() {
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const precision = useStore((s) => s.settings.precision);
  const shapes = doc.shapes.filter((s) => selection.includes(s.id));
  if (!shapes.length) return <div className="inspector"><DocumentPanel /></div>;
  const one = shapes.length === 1 ? shapes[0] : null;
  const ids = shapes.map((s) => s.id);
  const all = (fn: (s: Shape) => Shape) => store.updateShapes(ids, fn);
  const first = shapes[0];
  const m = one && one.type !== 'text' && one.type !== 'xline' ? measure(one) : null;
  return (
    <div className="inspector" key={ids.join()}>
      <p className="heading">{one ? TYPE_NAMES[one.type] : `${shapes.length} objects`}</p>
      {one && (
        <Section title="Exact geometry">
          <TextField label="Name" value={one.name} onChange={(name) => all((s) => ({ ...s, name }))} />
          <GeometryPanel s={one} />
          {m && <p className="note">Length {fmt(m.length, precision)}{m.area !== null ? ` · Area ${fmt(m.area, precision)}` : ''}</p>}
        </Section>
      )}
      <Section title="Object">
        <Check label="Construction (not exported)" checked={first.construction} onChange={(construction) => all((s) => ({ ...s, construction: s.type === 'xline' || construction }))} />
        <NumberField label="Object opacity" min={0} max={1} value={first.opacity} onChange={(opacity) => all((s) => ({ ...s, opacity }))} />
        <button onClick={act.duplicate}>Duplicate</button>
        <button onClick={act.remove}>Delete</button>
        <button onClick={() => act.reorder('up')}>Raise</button>
        <button onClick={() => act.reorder('down')}>Lower</button>
        <button onClick={() => act.reorder('front')}>To front</button>
        <button onClick={() => act.reorder('back')}>To back</button>
        <button onClick={act.joinSelected} disabled={shapes.length < 2}>Join</button>
        <button onClick={act.explodeSelected}>Explode</button>
      </Section>
      <Arrange shapes={shapes} />
      <StylePanel fills={first.fills} stroke={first.stroke}
        onFills={(fills) => all((s) => ({ ...s, fills: structuredClone(fills) }))}
        onStroke={(stroke) => {
          // Only the edited properties are applied, so mixed selections keep the rest.
          const changed = Object.fromEntries(Object.entries(stroke).filter(([k, val]) => val !== first.stroke[k as keyof typeof stroke]));
          all((s) => ({ ...s, stroke: { ...s.stroke, ...changed } }));
        }} />
    </div>
  );
}
