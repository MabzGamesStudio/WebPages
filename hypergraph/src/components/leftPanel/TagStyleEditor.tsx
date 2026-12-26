import type { DeepPartial, EdgeAppearance, NodeAppearance, RegistryEntry } from '../../types';
import { setTagStyle } from '../../core/registry/projectRegistry';
import { deepMerge } from '../../utils/deepMerge';
import { mutateActive } from '../../store/mutator';
import { useActiveProject } from '../../store/selectors';
import { Button } from '../common/Button';
import { Section } from '../common/Section';
import { ArrowHeadEditor } from '../rightPanel/appearance/ArrowHeadEditor';
import { LineStyleEditor } from '../rightPanel/appearance/LineStyleEditor';
import { ShapeAppearanceEditor } from '../rightPanel/appearance/ShapeAppearanceEditor';

type Style = NonNullable<RegistryEntry['style']>;

/**
 * The shared look of a tag: every node/edge carrying it inherits these values (below its own
 * overrides, above the project defaults). The editors show the complete look the tag produces, but
 * only what you change is stored in the tag, so the rest keeps following the defaults.
 */
export function TagStyleEditor({ tag, style }: { tag: string; style: Style | undefined }) {
  const { defaultNodeAppearance, defaultEdgeAppearance } = useActiveProject().settings;
  const node = deepMerge<NodeAppearance>(defaultNodeAppearance, style?.node as DeepPartial<NodeAppearance> | undefined);
  const edge = deepMerge<EdgeAppearance>(defaultEdgeAppearance, style?.edge as DeepPartial<EdgeAppearance> | undefined);

  const save = (next: Style, mergeKey: string): void =>
    mutateActive('Change tag style', (draft) => setTagStyle(draft, tag, next), { source: 'user', mergeKey: `tagstyle:${tag}:${mergeKey}` });
  const changeNode = (patch: DeepPartial<NodeAppearance>, key = ''): void =>
    save({ ...style, node: deepMerge<DeepPartial<NodeAppearance>>(style?.node ?? {}, patch) }, `node.${key}`);
  const changeEdge = (patch: DeepPartial<EdgeAppearance>, key = ''): void =>
    save({ ...style, edge: deepMerge<DeepPartial<EdgeAppearance>>(style?.edge ?? {}, patch) }, `edge.${key}`);

  return (
    <div className="hg-tag-style">
      <p className="hg-hint">Objects tagged “{tag}” look like this.</p>
      <Section title="Nodes" defaultOpen={false}>
        <ShapeAppearanceEditor value={node} onChange={changeNode} />
      </Section>
      <Section title="Edges" defaultOpen={false}>
        <LineStyleEditor value={edge.line} onChange={(line, key) => changeEdge({ line }, key)} />
        <ArrowHeadEditor side="head" value={edge.headHead} onChange={(headHead) => changeEdge({ headHead }, 'head')} />
        <ArrowHeadEditor side="tail" value={edge.tailHead} onChange={(tailHead) => changeEdge({ tailHead }, 'tail')} />
      </Section>
      <Button variant="ghost" disabled={!style?.node && !style?.edge} onClick={() => save({}, 'clear')}>Clear tag style</Button>
    </div>
  );
}
