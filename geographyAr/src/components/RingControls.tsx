import { formatDistance } from '../geo/wgs84';

export type RingLayer = 'countries' | 'towns';

export const RING_LIMITS = {
  // Slider range and fine/coarse nudge sizes, metres.
  countries: { min: 10_000, max: 20_000_000, steps: [50_000, 500_000] },
  towns: { min: 500, max: 500_000, steps: [100, 1_000] },
};

interface Props {
  layer: RingLayer;
  radius: number;
  count: number;
  crowded: number;
  busy: boolean;
  onLayer: (layer: RingLayer) => void;
  onRadius: (radius: number) => void;
}

export default function RingControls({ layer, radius, count, crowded, busy, onLayer, onRadius }: Props) {
  const { min, max, steps } = RING_LIMITS[layer];
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  // Logarithmic slider: equal travel for each tenfold change.
  const position = Math.log(radius / min) / Math.log(max / min);
  const nudge = (d: number) => (
    <button key={d} onClick={() => onRadius(clamp(radius + d))}>
      {d > 0 ? '+' : '−'}
      {formatDistance(Math.abs(d))}
    </button>
  );
  return (
    <div className="ring">
      <div className="ring__head">
        <div className="tabs">
          <button aria-pressed={layer === 'countries'} onClick={() => onLayer('countries')}>
            Countries
          </button>
          <button aria-pressed={layer === 'towns'} onClick={() => onLayer('towns')}>
            Towns
          </button>
        </div>
        <output>
          <strong>{formatDistance(radius)}</strong>
          <span>
            {busy ? 'updating…' : `${count} ${layer === 'towns' ? 'towns' : 'countries'}`}
            {!busy && crowded > 0 && ` · ${crowded} hidden, pinch to zoom`}
          </span>
        </output>
      </div>
      <input
        type="range"
        aria-label="Ring radius"
        min={0}
        max={1}
        step={0.001}
        value={position}
        onChange={(e) => onRadius(Math.round(min * Math.pow(max / min, Number(e.target.value))))}
      />
      <div className="ring__nudge">{[-steps[1], -steps[0], steps[0], steps[1]].map(nudge)}</div>
    </div>
  );
}
