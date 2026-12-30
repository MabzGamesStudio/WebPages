import type { Paint, Stroke, Stop } from '../model/types';
import { NumberField, TextField, Select, Check, Color, Section, Prefix, useLockedFrom } from './fields';

const defaultStops = (): Stop[] => [{ offset: 0, color: '#2563eb', opacity: 1 }, { offset: 1, color: '#db2777', opacity: 1 }];

function convert(p: Paint, type: Paint['type']): Paint {
  const stops = p.type === 'solid' ? [{ offset: 0, color: p.color, opacity: 1 }, { offset: 1, color: '#ffffff', opacity: 1 }] : p.stops;
  const spread = p.type === 'solid' ? 'pad' : p.spread;
  if (type === 'solid') return { type, color: stops[0].color, opacity: p.opacity };
  if (type === 'linear') return { type, angle: 0, stops, spread, opacity: p.opacity };
  return { type, cx: 0.5, cy: 0.5, r: 0.5, fx: 0.5, fy: 0.5, stops, spread, opacity: p.opacity };
}

function PaintEditor({ paint, onChange }: { paint: Paint; onChange: (p: Paint) => void }) {
  const lockedFrom = useLockedFrom(paint.type === 'solid' ? 0 : paint.stops.length);
  return (
    <>
      <Select k="type" label="Type" value={paint.type} onChange={(t) => onChange(convert(paint, t))} options={[['solid', 'Solid'], ['linear', 'Linear gradient'], ['radial', 'Radial gradient']]} />
      <NumberField k="opacity" label="Opacity" min={0} max={1} value={paint.opacity} onChange={(opacity) => onChange({ ...paint, opacity })} />
      {paint.type === 'solid' ? <Color k="color" label="Fill" value={paint.color} onChange={(color) => onChange({ ...paint, color })} /> : (
        <>
          <div className="ramp" style={{ background: `linear-gradient(90deg, ${[...paint.stops].sort((a, b) => a.offset - b.offset).map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})` }} />
          {paint.stops.map((stop, i) => {
            const set = (patch: Partial<Stop>) => onChange({ ...paint, stops: paint.stops.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div className="stop" key={i}>
                <Color k={`stops.${i}.color`} label={`Stop ${i + 1}`} value={stop.color} onChange={(color) => set({ color })} />
                <NumberField k={`stops.${i}.offset`} label="At %" min={0} max={100} value={stop.offset * 100} onChange={(o) => set({ offset: o / 100 })} />
                <NumberField k={`stops.${i}.opacity`} label="Alpha" min={0} max={1} value={stop.opacity} onChange={(opacity) => set({ opacity })} />
                <button aria-label={`Remove stop ${i + 1}`} disabled={paint.stops.length <= 2 || lockedFrom(`stops.`, i)} onClick={() => onChange({ ...paint, stops: paint.stops.filter((_, j) => j !== i) })}>×</button>
              </div>
            );
          })}
          <button onClick={() => {
            const sorted = [...paint.stops].sort((a, b) => a.offset - b.offset);
            // Insert into the widest gap.
            let at = 0.5, color = sorted[0].color, gap = -1;
            for (let i = 0; i < sorted.length - 1; i++) {
              const g = sorted[i + 1].offset - sorted[i].offset;
              if (g > gap) { gap = g; at = sorted[i].offset + g / 2; color = sorted[i + 1].color; }
            }
            onChange({ ...paint, stops: [...paint.stops, { offset: at, color, opacity: 1 }] });
          }}>Add stop</button>
          <Select k="spread" label="Spread" value={paint.spread} onChange={(spread) => onChange({ ...paint, spread })} options={[['pad', 'Pad'], ['reflect', 'Reflect'], ['repeat', 'Repeat']]} />
          {paint.type === 'linear' ? <NumberField k="angle" label="Angle" unit="°" value={paint.angle} onChange={(angle) => onChange({ ...paint, angle })} /> : (
            <>
              <NumberField k="cx" label="Center X %" value={paint.cx * 100} onChange={(n) => onChange({ ...paint, cx: n / 100 })} />
              <NumberField k="cy" label="Center Y %" value={paint.cy * 100} onChange={(n) => onChange({ ...paint, cy: n / 100 })} />
              <NumberField k="r" label="Radius %" min={0.1} value={paint.r * 100} onChange={(n) => onChange({ ...paint, r: n / 100 })} />
              <NumberField k="fx" label="Focus X %" value={paint.fx * 100} onChange={(n) => onChange({ ...paint, fx: n / 100 })} />
              <NumberField k="fy" label="Focus Y %" value={paint.fy * 100} onChange={(n) => onChange({ ...paint, fy: n / 100 })} />
            </>
          )}
        </>
      )}
    </>
  );
}

export default function StylePanel({ fills, stroke, onFills, onStroke }: {
  fills: Paint[]; stroke: Stroke; onFills: (f: Paint[]) => void; onStroke: (s: Stroke) => void;
}) {
  const set = (patch: Partial<Stroke>) => onStroke({ ...stroke, ...patch });
  const layerLocked = useLockedFrom(fills.length);
  return (
    <>
      <Section title="Stroke">
        <Check k="stroke.enabled" label="Draw outline" checked={stroke.enabled} onChange={(enabled) => set({ enabled })} />
        <Color k="stroke.color" label="Stroke" value={stroke.color} onChange={(color) => set({ color, enabled: true })} />
        <NumberField k="stroke.width" step={0.25} label="Width" min={0} value={stroke.width} onChange={(width) => set({ width, enabled: true })} />
        <NumberField k="stroke.opacity" label="Opacity" min={0} max={1} value={stroke.opacity} onChange={(opacity) => set({ opacity })} />
        <Select k="stroke.cap" label="Cap" value={stroke.cap} onChange={(cap) => set({ cap })} options={[['butt', 'Butt'], ['round', 'Round'], ['square', 'Square']]} />
        <Select k="stroke.join" label="Join" value={stroke.join} onChange={(join) => set({ join })} options={[['miter', 'Miter'], ['round', 'Round'], ['bevel', 'Bevel']]} />
        <TextField k="stroke.dash" label="Dash pattern (e.g. 8 4)" value={stroke.dash} validate={(t) => /^[\d.\s,]*$/.test(t)} onChange={(dash) => set({ dash })} />
      </Section>
      <Section title={`Fill layers (${fills.length})`}>
        {fills.map((paint, i) => (
          <div className="layer-paint" key={i}>
            <header>
              <b>Layer {i + 1}{i === fills.length - 1 && fills.length > 1 ? ' (top)' : ''}</b>
              <button aria-label={`Remove fill layer ${i + 1}`} disabled={layerLocked('fills.', i)} onClick={() => onFills(fills.filter((_, j) => j !== i))}>Remove</button>
            </header>
            <div className="grid">
              <Prefix value={`fills.${i}.`}><PaintEditor paint={paint} onChange={(p) => onFills(fills.map((x, j) => (j === i ? p : x)))} /></Prefix>
            </div>
          </div>
        ))}
        <button onClick={() => onFills([...fills, { type: 'solid', color: '#2563eb', opacity: fills.length ? 0.5 : 1 }])}>Add color</button>
        <button onClick={() => onFills([...fills, { type: 'linear', angle: 45, stops: defaultStops(), spread: 'pad', opacity: fills.length ? 0.6 : 1 }])}>Add gradient</button>
      </Section>
    </>
  );
}
