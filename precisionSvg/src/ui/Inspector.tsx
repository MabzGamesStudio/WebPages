import { v } from '../geom/vec';
import { useStore } from '../model/store';
import * as store from '../model/store';
import type { Shape } from '../model/types';
import { measure, TYPE_NAMES } from '../model/shapes';
import { linearArray, polarArray } from '../model/ops';
import { isLinked } from '../model/fills';
import { fmt } from '../io/svgExport';
import GeometryPanel from './GeometryPanel';
import StylePanel from './StylePanel';
import { NumberField, TextField, Check, Color, Section, Select, Scope, Prefix, LockScope } from './fields';
import * as act from './actions';

function Arrange({ shapes }: { shapes: Shape[] }) {
  const box = act.selectionBox(shapes);
  const artboard = useStore((s) => s.doc.artboard);
  const arrange = useStore((s) => s.settings.arrange);
  if (!box) return null;
  const put = (patch: Partial<typeof arrange>) => {
    const settings = store.get().settings;
    store.set({ settings: { ...settings, arrange: { ...settings.arrange, ...patch } } });
  };
  const { dx, dy, angle, factor, strokes, count, sweep } = arrange;
  const p = arrange.pivot ?? act.boxCenter(box);
  const one = shapes.length === 1;
  // Locking a pivot that follows the selection first pins it where it is.
  const pin = () => { if (!store.get().settings.arrange.pivot) put({ pivot: p }); };
  return (
    <>
      <Section title="Bounds" open={false}>
        <NumberField k={one ? 'box.x' : undefined} label="X" value={box.x0} onChange={(x) => act.move(x - box.x0, 0)} />
        <NumberField k={one ? 'box.y' : undefined} label="Y" value={box.y0} onChange={(y) => act.move(0, y - box.y0)} />
        <NumberField k={one ? 'box.w' : undefined} label="Width" min={1e-6} value={box.x1 - box.x0} onChange={(w) => box.x1 > box.x0 && act.scaleBy(w / (box.x1 - box.x0), v(box.x0, box.y0), false)} />
        <NumberField k={one ? 'box.h' : undefined} label="Height" min={1e-6} value={box.y1 - box.y0} onChange={(h) => box.y1 > box.y0 && act.scaleBy(h / (box.y1 - box.y0), v(box.x0, box.y0), false)} />
      </Section>
      <Scope value={null}>
        <Section title="Combine and offset">
          <button disabled={shapes.length < 2} onClick={() => act.boolean('union')}>Union</button>
          <button disabled={shapes.length < 2} onClick={() => act.boolean('subtract')}>Subtract</button>
          <button disabled={shapes.length < 2} onClick={() => act.boolean('intersect')}>Intersect</button>
          <button disabled={shapes.length < 2} onClick={() => act.boolean('exclude')}>Exclude</button>
          <p className="note">Subtract removes the upper shapes from the lowest one.</p>
          <NumberField k="settings.arrange.offset" label="Offset distance" value={arrange.offset} onChange={(n) => put({ offset: n })} />
          <Select k="settings.arrange.join" label="Corners" value={arrange.join} onChange={(join) => put({ join })} options={[['round', 'Round'], ['miter', 'Sharp']]} />
          <button className="wide" onClick={() => act.offset(arrange.offset, arrange.join)}>Offset copy</button>
          <p className="note">Positive grows a closed shape. Negative shrinks it, or picks the other side of an open curve.</p>
        </Section>
      </Scope>
      {/* These are tool settings, so their locks live with the settings rather than on the object. */}
      <Scope value={null}>
        <Section title="Transform and array" open={false}>
          <p className="note">Pivot for rotate, scale, mirror and polar array.</p>
          <NumberField k="settings.arrange.pivot.x" onLock={pin} label="Pivot X" value={p.x} onChange={(x) => put({ pivot: { x, y: p.y } })} />
          <NumberField k="settings.arrange.pivot.y" onLock={pin} label="Pivot Y" value={p.y} onChange={(y) => put({ pivot: { x: p.x, y } })} />
          <button onClick={() => put({ pivot: null })}>Selection center</button>
          <button onClick={() => put({ pivot: { x: artboard.width / 2, y: artboard.height / 2 } })}>Artboard center</button>
          <NumberField k="settings.arrange.dx" label="ΔX" value={dx} onChange={(n) => put({ dx: n })} />
          <NumberField k="settings.arrange.dy" label="ΔY" value={dy} onChange={(n) => put({ dy: n })} />
          <button onClick={() => act.move(dx, dy)}>Move</button>
          <button onClick={() => act.move(dx, dy, true)}>Move a copy</button>
          <NumberField k="settings.arrange.angle" label="Angle" unit="°" value={angle} onChange={(n) => put({ angle: n })} />
          <NumberField k="settings.arrange.factor" step={0.01} label="Scale ×" min={1e-6} value={factor} onChange={(n) => put({ factor: n })} />
          <button onClick={() => act.rotateBy(angle, p)}>Rotate</button>
          <button onClick={() => act.scaleBy(factor, p, strokes)}>Scale</button>
          <button onClick={() => act.rotateBy(angle, p, true)}>Rotate a copy</button>
          <Check k="settings.arrange.strokes" label="Scale line widths" checked={strokes} onChange={(b) => put({ strokes: b })} />
          <button onClick={() => act.flip('h', p)}>Mirror ↔</button>
          <button onClick={() => act.flip('v', p)}>Mirror ↕</button>
          <button onClick={() => act.flip('h', p, true)}>Mirrored copy ↔</button>
          <button onClick={() => act.flip('v', p, true)}>Mirrored copy ↕</button>
          <NumberField k="settings.arrange.count" step={0.1} label="Array count" min={2} max={500} value={count} onChange={(n) => put({ count: Math.round(n) })} />
          <NumberField k="settings.arrange.sweep" label="Polar span" unit="°" min={-360} max={360} value={sweep} onChange={(n) => put({ sweep: n })} />
          <button onClick={() => store.addShapes(polarArray(shapes, count, p, sweep))}>Polar array</button>
          <button onClick={() => store.addShapes(linearArray(shapes, count, dx, dy))}>Linear array (ΔX, ΔY)</button>
        </Section>
      </Scope>
      <Section title="Align" open={false}>
        {([['left', 'Left'], ['right', 'Right'], ['centerX', 'Center ↔'], ['centerY', 'Center ↕'], ['top', 'Top'], ['bottom', 'Bottom']] as const)
          .map(([k, name]) => <button key={k} onClick={() => act.align(k)}>{name}</button>)}
        <button onClick={() => act.distribute('x')}>Distribute ↔</button>
        <button onClick={() => act.distribute('y')}>Distribute ↕</button>
      </Section>
    </>
  );
}

/** Artboard locks are saved in the document. */
function useArtboardScope(): LockScope {
  const locks = useStore((s) => s.doc.locks);
  return {
    locked: (k) => !!locks?.includes(k),
    keys: () => locks ?? [],
    toggle: (k) => {
      const { doc } = store.get();
      store.commit({ ...doc, locks: doc.locks?.includes(k) ? doc.locks.filter((x) => x !== k) : [...(doc.locks ?? []), k] });
    },
  };
}

/** Field locks live on the objects, so they are saved, copied and undone with them. */
function shapeScope(shapes: Shape[]): LockScope {
  const locked = (k: string) => shapes.every((s) => s.fieldLocks?.includes(k));
  return {
    locked,
    keys: () => shapes.flatMap((s) => s.fieldLocks ?? []),
    toggle: (k) => {
      const on = !locked(k);
      store.updateShapes(shapes.map((s) => s.id), (s) => {
        const rest = (s.fieldLocks ?? []).filter((x) => x !== k);
        return { ...s, fieldLocks: on ? [...rest, k] : rest };
      });
    },
  };
}

function DocumentPanel() {
  const doc = useStore((s) => s.doc);
  const settings = useStore((s) => s.settings);
  const style = useStore((s) => s.style);
  const artboardScope = useArtboardScope();
  const board = (patch: Partial<typeof doc.artboard>) => {
    const now = store.get().doc;
    store.commit({ ...now, artboard: { ...now.artboard, ...patch } });
  };
  const set = (patch: Partial<typeof settings>) => store.set({ settings: { ...store.get().settings, ...patch } });
  return (
    <>
      <Section title="Artboard">
        <Scope value={artboardScope}>
          <NumberField k="artboard.width" label="Width" min={1} max={20000} value={doc.artboard.width} onChange={(width) => board({ width })} />
          <NumberField k="artboard.height" label="Height" min={1} max={20000} value={doc.artboard.height} onChange={(height) => board({ height })} />
          <Check k="artboard.transparent" label="Transparent background" checked={doc.artboard.transparent} onChange={(transparent) => board({ transparent })} />
          <Color k="artboard.background" label="Background" value={doc.artboard.background} onChange={(background) => board({ background, transparent: false })} />
        </Scope>
      </Section>
      <Section title="Grid and snapping">
        <NumberField k="settings.gridSize" label="Grid size" min={0.001} value={settings.gridSize} onChange={(gridSize) => set({ gridSize })} />
        <NumberField k="settings.gridMajor" step={0.1} label="Major every" min={1} max={20} value={settings.gridMajor} onChange={(n) => set({ gridMajor: Math.round(n) })} />
        <Check k="settings.gridVisible" label="Show grid (G)" checked={settings.gridVisible} onChange={(gridVisible) => set({ gridVisible })} />
        <Check k="settings.gridSnap" label="Grid snap (S)" checked={settings.gridSnap} onChange={(gridSnap) => set({ gridSnap })} />
        <Check k="settings.objectSnap" label="Object snap (O)" checked={settings.objectSnap} onChange={(objectSnap) => set({ objectSnap })} />
        <Check k="settings.rulers" label="Rulers" checked={settings.rulers} onChange={(rulers) => set({ rulers })} />
        {(Object.keys(settings.snaps) as (keyof typeof settings.snaps)[]).map((k) => (
          <Check key={k} k={`settings.snaps.${k}`} label={{ end: 'Endpoint', mid: 'Midpoint', center: 'Center', quad: 'Quadrant', intersection: 'Intersection', tangent: 'Tangent', perpendicular: 'Perpendicular', nearest: 'On curve' }[k]}
            checked={settings.snaps[k]} onChange={(on) => set({ snaps: { ...settings.snaps, [k]: on } })} />
        ))}
        <NumberField k="settings.angleStep" label="Angle step (Shift)" unit="°" min={0.1} max={180} value={settings.angleStep} onChange={(angleStep) => set({ angleStep })} />
        <NumberField k="settings.precision" step={0.05} label="Decimals shown" min={0} max={8} value={settings.precision} onChange={(n) => set({ precision: Math.round(n) })} />
      </Section>
      <p className="heading">Style for new objects</p>
      <Check k="style.construction" label="Draw as construction geometry (X)" checked={style.construction} onChange={(construction) => store.set({ style: { ...style, construction } })} />
      <Prefix value="style.">
        <StylePanel fills={style.fills} stroke={style.stroke} onFills={(fills) => store.set({ style: { ...store.get().style, fills } })} onStroke={(stroke) => store.set({ style: { ...store.get().style, stroke } })} />
      </Prefix>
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
      <Scope value={shapeScope(shapes)}>
      <p className="heading">{one ? TYPE_NAMES[one.type] : `${shapes.length} objects`}</p>
      {one && isLinked(one) && (
        <div className="linked">
          <span>Follows {one.link.ids.length} boundary object{one.link.ids.length === 1 ? '' : 's'}.</span>
          <button onClick={() => store.updateShapes([one.id], (s) => ({ ...s, link: undefined }) as Shape)}>Detach</button>
        </div>
      )}
      {one && (
        <Section title="Exact geometry">
          <TextField k="name" label="Name" value={one.name} onChange={(name) => all((s) => ({ ...s, name }))} />
          <GeometryPanel s={one} />
          {m && <p className="note">Length {fmt(m.length, precision)}{m.area !== null ? ` · Area ${fmt(m.area, precision)}` : ''}</p>}
        </Section>
      )}
      <Section title="Object">
        <Check k="construction" label="Construction (not exported)" checked={first.construction} onChange={(construction) => all((s) => ({ ...s, construction: s.type === 'xline' || construction }))} />
        <NumberField k="opacity" label="Object opacity" min={0} max={1} value={first.opacity} onChange={(opacity) => all((s) => ({ ...s, opacity }))} />
        <button onClick={act.duplicate}>Duplicate</button>
        <button onClick={act.remove}>Delete</button>
        <button onClick={() => act.reorder('up')}>Raise</button>
        <button onClick={() => act.reorder('down')}>Lower</button>
        <button onClick={() => act.reorder('front')}>To front</button>
        <button onClick={() => act.reorder('back')}>To back</button>
        <button onClick={act.joinSelected} disabled={shapes.length < 2}>Join</button>
        <button onClick={act.explodeSelected}>Explode</button>
        <button className="wide" onClick={act.toBezier}>Convert to Bézier (add handles)</button>
      </Section>
      <Arrange shapes={shapes} />
      <StylePanel fills={first.fills} stroke={first.stroke}
        onFills={(fills) => all((s) => ({ ...s, fills: structuredClone(fills) }))}
        onStroke={(stroke) => {
          // Only the edited properties are applied, so mixed selections keep the rest.
          const changed = Object.fromEntries(Object.entries(stroke).filter(([k, val]) => val !== first.stroke[k as keyof typeof stroke]));
          all((s) => ({ ...s, stroke: { ...s.stroke, ...changed } }));
        }} />
      </Scope>
    </div>
  );
}
