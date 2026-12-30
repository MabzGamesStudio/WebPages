import { useState, type ComponentProps } from 'react';
import LayerSettings from './LayerSettings';
import DownloadSettings from './DownloadSettings';
import { formatDistance, horizonDistance, type LatLon } from '../geo/wgs84';
import type { Settings, Update } from '../settings';

interface Props {
  settings: Settings;
  update: Update;
  declination: number;
  gpsAltitude: number | null;
  manual: LatLon | null;
  onManual: (place: LatLon | null) => void;
  onClose: () => void;
  onReset: () => void;
  downloads: Omit<ComponentProps<typeof DownloadSettings>, 'settings' | 'update'>;
}

export default function SettingsPanel({
  settings,
  update,
  declination,
  gpsAltitude,
  manual,
  onManual,
  onClose,
  onReset,
  downloads,
}: Props) {
  const [lat, setLat] = useState(manual?.lat.toString() ?? '');
  const [lon, setLon] = useState(manual?.lon.toString() ?? '');
  const [reset, setReset] = useState(false);
  const valid = lat.trim() !== '' && lon.trim() !== '' && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;

  const slider = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    set: (v: number) => void,
    shown: string,
  ) => (
    <label className="field">
      <span>
        {label} <b>{shown}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );
  const toggle = (label: string, key: 'borders' | 'grid' | 'names' | 'declination') => (
    <label className="check">
      <input type="checkbox" checked={settings[key]} onChange={(e) => update({ [key]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <div className="panel settings">
      <div className="panel__head">
        <h2>Settings</h2>
        <div className="panel__head-actions">
          <button className="safe-space-trigger" data-safe-space-open title="Safe screen space">
            Safe space
          </button>
          <button onClick={onClose}>Close</button>
        </div>
      </div>
      <div className="tabs" role="group" aria-label="Units">
        <button aria-pressed={settings.units === 'mi'} onClick={() => update({ units: 'mi' })}>
          Miles
        </button>
        <button aria-pressed={settings.units === 'km'} onClick={() => update({ units: 'km' })}>
          Kilometres
        </button>
      </div>
      <LayerSettings settings={settings} update={update} />
      <DownloadSettings {...downloads} settings={settings} update={update} />
      {slider(
        'Camera field of view (long side)',
        settings.fov,
        20,
        110,
        0.5,
        (fov) => update({ fov }),
        `${settings.fov.toFixed(1)}°`,
      )}
      {slider(
        'Compass correction',
        settings.trim,
        -180,
        180,
        0.5,
        (trim) => update({ trim }),
        `${settings.trim.toFixed(1)}°`,
      )}
      {toggle(`Correct magnetic north (${declination.toFixed(1)}° here)`, 'declination')}
      {slider(
        'Viewing height',
        Math.log10(settings.eyeHeight),
        0,
        5,
        0.01,
        (v) => update({ eyeHeight: Math.round(Math.pow(10, v) * 10) / 10 }),
        `${settings.eyeHeight < 100 ? `${settings.eyeHeight.toFixed(1)} m` : formatDistance(settings.eyeHeight)} · horizon ${formatDistance(horizonDistance(settings.eyeHeight))}`,
      )}
      {gpsAltitude !== null && gpsAltitude > 1 && (
        <button onClick={() => update({ eyeHeight: Math.round(gpsAltitude) })}>
          Use GPS altitude ({Math.round(gpsAltitude)} m)
        </button>
      )}
      {toggle('Borders and coastlines', 'borders')}
      {toggle('Latitude / longitude grid', 'grid')}
      {toggle('Place names', 'names')}
      {slider(
        'Ring wall height',
        settings.wallRise,
        5,
        45,
        1,
        (wallRise) => update({ wallRise }),
        `${settings.wallRise}°`,
      )}
      {slider(
        'Ring wall strength',
        settings.wallOpacity,
        0.3,
        1,
        0.05,
        (wallOpacity) => update({ wallOpacity }),
        `${Math.round(settings.wallOpacity * 100)}%`,
      )}

      <fieldset>
        <legend>Location override</legend>
        <input
          inputMode="decimal"
          aria-label="Latitude"
          placeholder="Latitude"
          value={lat}
          onChange={(e) => setLat(e.target.value)}
        />
        <input
          inputMode="decimal"
          aria-label="Longitude"
          placeholder="Longitude"
          value={lon}
          onChange={(e) => setLon(e.target.value)}
        />
        <button disabled={!valid} onClick={() => onManual({ lat: Number(lat), lon: Number(lon) })}>
          Use these
        </button>
        <button onClick={() => onManual(null)}>Use GPS</button>
      </fieldset>
      <button
        onClick={() => {
          onReset();
          setLat('');
          setLon('');
          setReset(true);
        }}
      >
        Reset compass, orientation and location
      </button>
      {reset && <p className="hint">Reset. Tip the phone toward the ground to set the compass again.</p>}
      <p className="hint">
        Borders: Natural Earth (1:10m). States and water: Natural Earth. Town names: GeoNames, CC BY 4.0. Town borders:
        © OpenStreetMap contributors. Terrain and buildings are not modelled.
      </p>
    </div>
  );
}
