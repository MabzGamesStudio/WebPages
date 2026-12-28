import { LAYER_KEYS, MILE, type Layer, type LayerKey } from '../geo/layers';
import type { Settings, Update } from '../settings';

const TITLES: Record<LayerKey, string> = { town: 'Towns', state: 'States / provinces', country: 'Countries' };

/** A number box that only commits when you leave it, so typing is not fought. */
function Distance({
  label,
  value,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  unit: number;
  onChange: (m: number) => void;
}) {
  const shown = +(value / unit).toFixed(2);
  return (
    <label>
      <span>{label}</span>
      <input
        key={`${value}:${unit}`}
        inputMode="decimal"
        defaultValue={shown}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(n) && n >= 0) onChange(n * unit);
          else e.target.value = String(shown);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

export default function LayerSettings({ settings, update }: { settings: Settings; update: Update }) {
  const unit = settings.units === 'mi' ? MILE : 1000;
  const set = (key: LayerKey, patch: Partial<Layer>) =>
    update({ layers: { ...settings.layers, [key]: { ...settings.layers[key], ...patch } } });

  return (
    <fieldset className="layers">
      <legend>Layers (distances in {settings.units})</legend>
      {LAYER_KEYS.map((key) => {
        const layer = settings.layers[key];
        return (
          <div key={key} className="layer">
            <label className="check">
              <input type="checkbox" checked={layer.on} onChange={(e) => set(key, { on: e.target.checked })} />
              {TITLES[key]}
            </label>
            <div className="layer__span">
              <Distance label="From" unit={unit} value={layer.min} onChange={(min) => set(key, { min })} />
              <Distance label="To" unit={unit} value={layer.max} onChange={(max) => set(key, { max })} />
              <Distance
                label="Step"
                unit={unit}
                value={layer.step}
                onChange={(step) => step > 0 && set(key, { step })}
              />
            </div>
          </div>
        );
      })}
      <label className="check">
        <input type="checkbox" checked={settings.water} onChange={(e) => update({ water: e.target.checked })} />
        Bodies of water
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.limitExplore}
          onChange={(e) => update({ limitExplore: e.target.checked })}
        />
        Apply the From/To distances in Explore too
      </label>
      <p className="hint">
        In Ring mode the finest layer whose span includes the radius names the wall. Coarser layers fill any gaps.
      </p>
    </fieldset>
  );
}
