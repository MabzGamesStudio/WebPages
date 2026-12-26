import type { InspectorTabProps } from './selectionTypes';
import { ButtonConfigEditor } from './ButtonConfigEditor';
import { EdgeAppearanceEditor } from './appearance/EdgeAppearanceEditor';
import { NodeAppearanceEditor } from './appearance/NodeAppearanceEditor';

/**
 * Appearance of the selection (nodes and/or edges), plus the button configuration
 * (shape, size, offset, label) for single and multi-node views.
 * Edits go through mutateActive so they are undoable; sliders use a mergeKey so a drag is one step.
 */
export function AppearanceTab({ selection }: InspectorTabProps) {
  return (
    <div className="hg-appearance">
      {selection.nodes.length > 0 && <NodeAppearanceEditor nodes={selection.nodes} />}
      {selection.edges.length > 0 && <EdgeAppearanceEditor edges={selection.edges} />}
      <ButtonConfigEditor selection={selection} />
    </div>
  );
}
