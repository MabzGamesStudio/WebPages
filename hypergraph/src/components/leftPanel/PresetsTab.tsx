import { useState } from 'react';
import type { PresetConfig } from '../../types';
import { insertPreset } from '../../app/actions';
import { PresetConfigError, PRESETS } from '../../core/presets';
import { notify } from '../../store/notificationStore';
import { Button } from '../common/Button';
import { PresetConfigForm } from './PresetConfigForm';

/**
 * The generators (array, matrix, list, tree, neural network, architecture, codebase, Wave Function Collapse). Pick one, set its options,
 * and "Add to plane" puts the result in the middle of what you are looking at as one undoable
 * step and selects it. A configuration a preset cannot use is explained under the form.
 */
export function PresetsTab() {
  const [selectedId, setSelectedId] = useState(PRESETS[0]?.id);
  const preset = PRESETS.find((p) => p.id === selectedId);
  const [configs, setConfigs] = useState<Record<string, PresetConfig>>({});
  const [error, setError] = useState<string | null>(null);
  const config = preset ? (configs[preset.id] ?? preset.defaultConfig) : {};

  const add = (): void => {
    if (!preset) return;
    try {
      insertPreset(preset.id, config);
      setError(null);
      notify.success(
        preset.opensInViewMode
          ? 'Click a cell to collapse it. To remove the board, switch to Edit and undo.'
          : `Added ${preset.name.toLowerCase()}. Undo removes it.`,
      );
    } catch (e) {
      if (!(e instanceof PresetConfigError)) throw e;
      setError(e.message);
    }
  };

  return (
    <div className="hg-presets">
      <ul className="hg-presets__list">
        {PRESETS.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={`hg-presets__item${p.id === selectedId ? ' is-active' : ''}`}
              aria-pressed={p.id === selectedId}
              onClick={() => {
                setSelectedId(p.id);
                setError(null);
              }}
            >
              <strong>{p.name}</strong>
              <span>{p.description}</span>
            </button>
          </li>
        ))}
      </ul>
      {preset && (
        <>
          <PresetConfigForm preset={preset} config={config} onChange={(next) => setConfigs((c) => ({ ...c, [preset.id]: next }))} />
          {error && <p className="hg-form-error" role="alert">{error}</p>}
          <div className="hg-row">
            <Button variant="primary" onClick={add}>Add to plane</Button>
            <Button variant="ghost" onClick={() => { setConfigs((c) => ({ ...c, [preset.id]: preset.defaultConfig })); setError(null); }}>Reset options</Button>
          </div>
        </>
      )}
    </div>
  );
}
