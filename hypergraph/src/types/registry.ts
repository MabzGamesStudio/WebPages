import type { PartialEdgeAppearance, PartialNodeAppearance } from './appearance';

/**
 * The project registry auto-collects every tag, color, gradient, font, image
 * and data key used anywhere in the project, so that they can be listed,
 * renamed and given shared styling from one place.
 */
export type RegistryKind = 'tag' | 'color' | 'gradient' | 'font' | 'image' | 'dataKey';

export interface RegistryEntry {
  /** The value itself: tag text, "#ff8800", font family, image src hash, ... */
  key: string;
  kind: RegistryKind;
  label?: string;
  /** How many objects reference this entry. Recomputed by core/registry. */
  usageCount: number;
  /** Keep the entry even when usageCount drops to 0. */
  pinned: boolean;
  /**
   * Shared styling for 'tag' entries: any node/edge carrying this tag inherits it
   * (below the object's own appearance, above project defaults).
   */
  style?: {
    node?: PartialNodeAppearance;
    edge?: PartialEdgeAppearance;
  };
}

export type ProjectRegistry = Record<RegistryKind, Record<string, RegistryEntry>>;
