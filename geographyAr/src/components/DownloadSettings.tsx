import { useState } from 'react';
import { stateEntryFor, type useStates } from '../hooks/useStates';
import type { useTownBorders } from '../hooks/useTownBorders';
import type { Settings, Update } from '../settings';
import { DEFAULT_SERVER } from '../geo/townBorders';

interface Props {
  states: ReturnType<typeof useStates>;
  towns: ReturnType<typeof useTownBorders>;
  country: string | null;
  settings: Settings;
  update: Update;
}

const size = (bytes: number) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.ceil(bytes / 1e3)} KB`);

export default function DownloadSettings({ states, towns, country, settings, update }: Props) {
  const [choice, setChoice] = useState('');
  const here = country ? stateEntryFor(states.index, country) : undefined;
  const chosen = states.index.find((e) => e.code === choice);
  const button = (code: string, label: string) => (
    <button disabled={states.busy !== null || states.stored.includes(code)} onClick={() => void states.download(code)}>
      {states.stored.includes(code) ? `${label}: saved` : states.busy === code ? 'Downloading…' : `Download ${label}`}
    </button>
  );

  return (
    <>
      <fieldset className="downloads">
        <legend>State / province borders</legend>
        {here && button(here.code, `${here.country} (${size(here.bytes)})`)}
        <select aria-label="Another country" value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Another country…</option>
          {states.index.map((e) => (
            <option key={e.code} value={e.code}>
              {e.country} ({e.count})
            </option>
          ))}
        </select>
        {chosen && button(chosen.code, `${chosen.country} (${size(chosen.bytes)})`)}
        {states.stored.map((code) => (
          <div key={code} className="downloads__row">
            <span>{states.index.find((e) => e.code === code)?.country ?? code}</span>
            <button onClick={() => void states.remove(code)}>Remove</button>
          </div>
        ))}
        {states.error && <p className="hint warn">{states.error}</p>}
      </fieldset>

      <fieldset className="downloads">
        <legend>Town borders</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.autoTowns}
            onChange={(e) => update({ autoTowns: e.target.checked })}
          />
          Download automatically when needed
        </label>
        <div className="downloads__row">
          <span>{towns.savedAreas} saved area(s)</span>
          <button disabled={!towns.savedAreas} onClick={() => void towns.forget()}>
            Delete all
          </button>
        </div>
        <label>
          Server (Overpass API)
          <input
            key={settings.townServer}
            defaultValue={settings.townServer}
            onBlur={(e) => update({ townServer: e.target.value.trim() || DEFAULT_SERVER })}
          />
        </label>
        <p className="hint">From OpenStreetMap. A download sends the server the rough area around you.</p>
      </fieldset>
    </>
  );
}
