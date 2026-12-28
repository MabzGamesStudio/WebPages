import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_LAYERS, MILE } from './geo/layers';
import { DEFAULT_SERVER } from './geo/townBorders';
import type { Units } from './geo/wgs84';

export const defaults = {
  fov: 67,
  trim: 0,
  declination: true,
  eyeHeight: 1.7,
  borders: true,
  grid: true,
  names: true,
  wallRise: 14,
  wallOpacity: 1,
  minimap: true,
  minimapView: 'world' as 'world' | 'ring',
  units: (typeof navigator !== 'undefined' && navigator.language === 'en-US' ? 'mi' : 'km') as Units,
  radius: 25 * MILE,
  layers: DEFAULT_LAYERS,
  water: true,
  limitExplore: true,
  autoTowns: true,
  townServer: DEFAULT_SERVER,
};

export type Settings = typeof defaults;
export type Update = (patch: Partial<Settings>) => void;

const KEY = 'geography-ar';

export function useSettings(): [Settings, Update] {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    } catch {
      return defaults;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Storage can be blocked; settings then last for this visit only.
    }
  }, [settings]);
  const update = useCallback<Update>((patch) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update];
}
