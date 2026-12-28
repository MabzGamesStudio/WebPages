export type LayerKey = 'town' | 'state' | 'country';

/** Finest first: the order in which layers win a stretch of wall. */
export const LAYER_KEYS: LayerKey[] = ['town', 'state', 'country'];

export interface Layer {
  on: boolean;
  /** Distance span and nudge step, metres. */
  min: number;
  max: number;
  step: number;
}

export type Layers = Record<LayerKey, Layer>;

export const MILE = 1609.344;

export const DEFAULT_LAYERS: Layers = {
  town: { on: true, min: 0, max: 50 * MILE, step: 0.5 * MILE },
  state: { on: true, min: 0, max: 1000 * MILE, step: 10 * MILE },
  country: { on: true, min: 0, max: 12_500 * MILE, step: 100 * MILE },
};

export const covers = (layer: Layer, distance: number) =>
  layer.on && distance >= layer.min - 1 && distance <= layer.max + 1;

/**
 * The layer that names the wall at this radius, followed by the coarser ones
 * that fill in where it has no data (unincorporated land, states not stored).
 */
export function layersAt(layers: Layers, radius: number): LayerKey[] {
  const first = LAYER_KEYS.findIndex((k) => covers(layers[k], radius));
  if (first < 0) return [];
  return LAYER_KEYS.slice(first).filter((k, i) => i === 0 || layers[k].on);
}
