import type { GraphNode } from '../../../types';
import { Button } from '../../common/Button';
import { Section } from '../../common/Section';
import { useEdit } from '../useEdit';
import { AnimationEditor } from './AnimationEditor';
import { ShapeAppearanceEditor } from './ShapeAppearanceEditor';
import { useResolvedNode } from './useResolvedSelection';
import { ZoomScalingEditor } from './ZoomScalingEditor';

/**
 * Node appearance: shape, size, offset, fill/gradient, outline, shadow, image background, text,
 * zoom scaling and animations. Shows the resolved look of the first selected node; every change
 * applies to all selected nodes in one undoable step.
 */
export function NodeAppearanceEditor({ nodes }: { nodes: GraphNode[] }) {
  const edit = useEdit({ nodes, edges: [] });
  const appearance = useResolvedNode(nodes[0]);
  if (!appearance) return null;

  return (
    <section className="hg-node-appearance">
      <h3 className="hg-section-title">
        {nodes.length === 1 ? 'Node' : `${nodes.length} nodes`}
        <Button variant="ghost" title="Forget this node's own look so it inherits the defaults and tag styles again" onClick={() => edit.resetAppearance('Reset node appearance')}>
          Reset
        </Button>
      </h3>
      {nodes.length > 1 && <p className="hg-hint">Showing the first node. Changes apply to all {nodes.length}.</p>}
      <ShapeAppearanceEditor value={appearance} onChange={(patch, key) => edit.appearance('Edit node appearance', { node: patch }, key)} />
      <Section title="Zoom scaling" defaultOpen={false}>
        <ZoomScalingEditor value={appearance.zoomScaling} onChange={(zoomScaling) => edit.appearance('Edit zoom scaling', { node: { zoomScaling } })} />
      </Section>
      <Section title="Animations" defaultOpen={false}>
        <AnimationEditor kind="node" appearance={appearance} edit={edit} />
      </Section>
    </section>
  );
}
