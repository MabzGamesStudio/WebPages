import type { Vec2 } from './common';
import type { GraphEdge, GraphNode } from './graph';

export type PresetFieldSchema =
  | { key: string; label: string; type: 'number'; default: number; min?: number; max?: number; step?: number }
  | { key: string; label: string; type: 'boolean'; default: boolean }
  | { key: string; label: string; type: 'string'; default: string }
  /**
   * Something the person picks from disk. The config value is the picked content as a JSON string
   * (see core/presets/fileValues.ts) or '' for "nothing picked", so generate stays pure.
   */
  | { key: string; label: string; type: 'file'; source: 'codeFolder' | 'image'; default: string }
  | {
      key: string;
      label: string;
      type: 'select';
      default: string;
      options: Array<{ value: string; label: string }>;
    };

export type PresetConfig = Record<string, number | boolean | string>;

export interface PresetResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Views nested inside nodes of this result. A parent always comes before its children. */
  subgraphs?: PresetSubgraph[];
}

export interface PresetSubgraph {
  /** Id of the node (of the result or of an earlier subgraph) that owns this view. */
  ownerId: string;
  name: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * A configurable generator of a small graph (array, matrix, list, tree, neural net...).
 * Configuration UI is generated from `fields`, so adding a preset never needs UI code.
 */
export interface PresetDefinition {
  id: string;
  name: string;
  description: string;
  fields: PresetFieldSchema[];
  defaultConfig: PresetConfig;
  /** The result is meant to be interacted with (click triggers): switch to view mode after adding it. */
  opensInViewMode?: boolean;
  /** Pure: returns brand-new nodes/edges with fresh unique ids, centered on `origin`. */
  generate(config: PresetConfig, origin: Vec2): PresetResult;
}
