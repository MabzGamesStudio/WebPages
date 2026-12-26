import type { GraphEdge } from '../../../types';
import { Button } from '../../common/Button';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Section } from '../../common/Section';
import { useEdit } from '../useEdit';
import { AnimationEditor } from './AnimationEditor';
import { ArrowHeadEditor } from './ArrowHeadEditor';
import { GeometryEditor } from './GeometryEditor';
import { LineStyleEditor } from './LineStyleEditor';
import { ShapeAppearanceEditor } from './ShapeAppearanceEditor';
import { useResolvedEdge } from './useResolvedSelection';
import { ZoomScalingEditor } from './ZoomScalingEditor';

/**
 * Edge appearance: line (width, dashed/dotted, color incl. along-path gradient), an arrow head on
 * each side, route and click padding, the badge (shape/text/image on the edge), zoom scaling and
 * animations. Shows the resolved look of the first selected edge; changes apply to all selected edges.
 */
export function EdgeAppearanceEditor({ edges }: { edges: GraphEdge[] }) {
  const edit = useEdit({ nodes: [], edges });
  const appearance = useResolvedEdge(edges[0]);
  if (!appearance) return null;
  const set = (label: string, patch: Parameters<typeof edit.appearance>[1]['edge'], key?: string) => edit.appearance(label, { edge: patch }, key);

  return (
    <section className="hg-edge-appearance">
      <h3 className="hg-section-title">
        {edges.length === 1 ? 'Edge' : `${edges.length} edges`}
        <Button variant="ghost" title="Forget this edge's own look so it inherits the defaults and tag styles again" onClick={() => edit.resetAppearance('Reset edge appearance')}>
          Reset
        </Button>
      </h3>
      {edges.length > 1 && <p className="hg-hint">Showing the first edge. Changes apply to all {edges.length}.</p>}

      <Section title="Line">
        <LineStyleEditor value={appearance.line} onChange={(line, key) => set('Edit edge line', { line }, key)} />
      </Section>

      <Section title="Start arrow">
        <ArrowHeadEditor side="tail" value={appearance.tailHead} onChange={(tailHead) => set('Edit start arrow', { tailHead }, 'tailHead')} />
      </Section>
      <Section title="End arrow">
        <ArrowHeadEditor side="head" value={appearance.headHead} onChange={(headHead) => set('Edit end arrow', { headHead }, 'headHead')} />
      </Section>

      <Section title="Route">
        <GeometryEditor edges={edges} edit={edit} />
        <Field label="Click padding">
          <NumberInput value={appearance.hitPadding} min={0} unit="px" onChange={(hitPadding) => set('Edit click padding', { hitPadding }, 'hitPadding')} />
        </Field>
      </Section>

      <Section title="Badge (text / image on the edge)" defaultOpen={false}>
        <Field label="Position">
          <NumberInput value={appearance.badgeAnchor} min={0} max={1} step={0.05} onChange={(badgeAnchor) => set('Move badge', { badgeAnchor }, 'badgeAnchor')} />
        </Field>
        <ShapeAppearanceEditor value={appearance.badge} onChange={(badge, key) => set('Edit edge badge', { badge }, `badge.${key ?? ''}`)} />
      </Section>

      <Section title="Zoom scaling" defaultOpen={false}>
        <ZoomScalingEditor value={appearance.zoomScaling} onChange={(zoomScaling) => set('Edit zoom scaling', { zoomScaling })} />
      </Section>
      <Section title="Animations" defaultOpen={false}>
        <AnimationEditor kind="edge" appearance={appearance} edit={edit} />
      </Section>
    </section>
  );
}
