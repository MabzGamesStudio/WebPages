import type { Id, MutationMeta, PresetConfig, PresetDefinition, PresetResult, ProjectRecipe, Vec2 } from '../../types';
import { addMany, addSubgraphs } from '../model/mutations';
import { arrayPreset } from './arrayPreset';
import { architecturePreset } from './architecturePreset';
import { binaryTreePreset } from './binaryTreePreset';
import { codebasePreset } from './codebasePreset';
import { PresetConfigError } from './errors';
import { listPreset } from './listPreset';
import { matrixPreset } from './matrixPreset';
import { neuralNetworkPreset } from './neuralNetworkPreset';
import { wfcPreset } from './wfcPreset';

export { PresetConfigError } from './errors';

/** To add a preset: create <name>Preset.ts exporting a PresetDefinition and list it here. */
export const PRESETS: PresetDefinition[] = [
  arrayPreset,
  matrixPreset,
  listPreset,
  binaryTreePreset,
  neuralNetworkPreset,
  architecturePreset,
  codebasePreset,
  wfcPreset,
];

export function getPreset(id: string): PresetDefinition | undefined {
  return PRESETS.find((p) => p.id === id);
}

function requirePreset(id: string): PresetDefinition {
  const preset = getPreset(id);
  if (!preset) throw new PresetConfigError(`There is no preset called "${id}".`);
  return preset;
}

/** Generates a preset by id (the config is sanitized by the preset itself). Throws PresetConfigError for an unknown id or an unusable config. */
export function generatePreset(presetId: string, config: PresetConfig, origin: Vec2): PresetResult {
  return requirePreset(presetId).generate(config, origin);
}

/** Everything needed to put a preset on the plane as ONE undoable step. */
export interface PresetInsertion {
  /** Undo label: "Add Binary tree preset". */
  label: string;
  meta: MutationMeta;
  /** Adds the generated objects to the view (apply it with the active mutator; pure otherwise). */
  recipe: ProjectRecipe;
  /** Ids of what the recipe creates, so the caller can select them afterwards. */
  nodeIds: Id[];
  edgeIds: Id[];
  opensInViewMode: boolean;
  /** Nodes the recipe creates, nested views included. */
  totalNodes: number;
}

/**
 * Generates the preset and prepares its insertion into `viewId`. Core stays free of stores, so
 * the caller applies it: `mutateActive(plan.label, plan.recipe, plan.meta)` (app/actions does).
 * Throws PresetConfigError for an unknown preset or an unusable config; nothing is created then.
 */
export function planPresetInsertion(presetId: string, config: PresetConfig, viewId: Id, origin: Vec2): PresetInsertion {
  const preset = requirePreset(presetId);
  const { nodes, edges, subgraphs = [] } = preset.generate(config, origin);
  return {
    label: `Add ${preset.name} preset`,
    meta: { source: 'preset' },
    recipe: (draft) => {
      addMany(draft, viewId, nodes, edges);
      addSubgraphs(draft, viewId, subgraphs);
    },
    totalNodes: subgraphs.reduce((sum, s) => sum + s.nodes.length, nodes.length),
    nodeIds: nodes.map((node) => node.id),
    edgeIds: edges.map((edge) => edge.id),
    opensInViewMode: preset.opensInViewMode === true,
  };
}
