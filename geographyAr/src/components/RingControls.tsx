import { layersAt, type LayerKey, type Layers } from '../geo/layers';
import { formatDistance } from '../geo/wgs84';

export const MIN_RADIUS = 500;
export const MAX_RADIUS = 20_000_000;

const NAMES: Record<LayerKey, string> = { town: 'Towns', state: 'States / provinces', country: 'Countries' };

interface Props {
  layers: Layers;
  radius: number;
  summary: string;
  onRadius: (radius: number) => void;
}

export default function RingControls({ layers, radius, summary, onRadius }: Props) {
  const clamp = (v: number) => Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, v));
  const primary = layersAt(layers, radius)[0];
  const step = layers[primary ?? 'country'].step;
  // Logarithmic slider: equal travel for each tenfold change.
  const position = Math.log(radius / MIN_RADIUS) / Math.log(MAX_RADIUS / MIN_RADIUS);
  const nudge = (d: number) => (
    <button key={d} onClick={() => onRadius(clamp(radius + d))}>
      {d > 0 ? '+' : '−'}
      {formatDistance(Math.abs(d))}
    </button>
  );
  return (
    <div className="ring">
      <div className="ring__head">
        <strong className="ring__layer">{primary ? NAMES[primary] : 'No layer at this distance'}</strong>
        <output>
          <strong>{formatDistance(radius)}</strong>
          <span>{summary}</span>
        </output>
      </div>
      <input
        type="range"
        aria-label="Ring radius"
        min={0}
        max={1}
        step={0.0005}
        value={position}
        onChange={(e) => onRadius(Math.round(MIN_RADIUS * Math.pow(MAX_RADIUS / MIN_RADIUS, Number(e.target.value))))}
      />
      <div className="ring__nudge">{[-10 * step, -step, step, 10 * step].map(nudge)}</div>
    </div>
  );
}
