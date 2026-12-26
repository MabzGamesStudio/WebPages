import type { Id } from './common';

export type AppMode = 'edit' | 'view';

export type ToolId =
  | 'select'
  | 'multiSelect' // marquee over nodes AND edges
  | 'multiSelectNodes'
  | 'multiSelectEdges'
  | 'createNode'
  | 'createEdge'
  | 'pan';

export type LeftTabId = 'presets' | 'globalOptions' | 'registry' | 'views';
export type RightTabId = 'metadata' | 'appearance' | 'data' | 'triggers';

export interface PanelState {
  open: boolean;
  width: number;
}

/** One step of the user's route through nested graph views. */
export interface PathStep {
  viewId: Id;
  /** The node/edge whose subgraph was entered to arrive here (undefined for the root). */
  via?: { kind: 'node' | 'edge'; id: Id };
}

export type NavigationPath = PathStep[];
