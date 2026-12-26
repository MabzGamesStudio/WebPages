import type { ColorString, Id } from './common';
import type { EdgeAppearance, NodeAppearance, TextStyle } from './appearance';
import type { GraphView, InfoPanelConfig } from './graph';
import type { ProjectRegistry } from './registry';

export interface GlobalTriggerDef {
  id: Id;
  /** Event name raised on the TriggerEngine, e.g. "reset". */
  event: string;
  label: string;
  description?: string;
}

/** A button shown in view mode (overlay on the canvas) that raises a global trigger. */
export interface GlobalButtonConfig {
  id: Id;
  label: string;
  event: string;
  corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  textStyle?: Partial<TextStyle>;
}

/** "Global options" tab. Scripts may read/write these via ScriptApi.setGlobalSetting. */
export interface ProjectSettings {
  gridSize: number;
  backgroundColor: ColorString;
  gridColor: ColorString;
  zoomLimits: { min: number; max: number };
  defaultNodeAppearance: NodeAppearance;
  defaultEdgeAppearance: EdgeAppearance;
  infoPanelDefaults: { node: InfoPanelConfig; edge: InfoPanelConfig };
  globalTriggers: GlobalTriggerDef[];
  globalButtons: GlobalButtonConfig[];
  animationsEnabled: boolean;
  scriptingEnabled: boolean;
  /** Max chain length for events triggering events. */
  maxTriggerDepth: number;
  /** The most nodes the whole project (all views together) may hold. */
  maxNodes: number;
  /** How many layers the "Deep" dependency button follows at first. */
  dependencyDepth: number;
}

export interface Project {
  /** Bumped by core/io/migrate.ts when the JSON shape changes. */
  schemaVersion: number;
  id: Id;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** The entry graph view. Other views are reached via node/edge `subgraph` references. */
  rootViewId: Id;
  views: Record<Id, GraphView>;
  registry: ProjectRegistry;
  settings: ProjectSettings;
}

export interface ProjectSummary {
  id: Id;
  name: string;
  updatedAt: string;
}
