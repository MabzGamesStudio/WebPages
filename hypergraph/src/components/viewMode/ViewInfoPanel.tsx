import type { GraphEdge, GraphNode, GraphObject, InfoFieldKey, InfoPanelConfig, JsonValue } from '../../types';
import { createUserEvent, buttonEventName } from '../../core/triggers/triggerEvents';
import { getAdjacentNodes, getEndpoints, own } from '../../core/model/queries';
import { runButtonCommand } from '../../store/buttonCommands';
import { dispatchTrigger } from '../../store/engines';
import { currentViewIdNow, enterSubgraph } from '../../store/navigationController';
import { useActiveProject, useCurrentView, useSelectedObjects } from '../../store/selectors';
import { Button } from '../common/Button';

const text = (value: JsonValue): string => (typeof value === 'string' ? value : (JSON.stringify(value) ?? ''));

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="hg-info__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Card({ object, config }: { object: GraphObject; config: InfoPanelConfig }) {
  const project = useActiveProject();
  const view = useCurrentView();
  const show = (field: InfoFieldKey): boolean => config.fields.includes(field);
  const subgraph = object.subgraph ? own(project.views, object.subgraph) : undefined;
  const ref = { kind: object.kind, id: object.id } as const;

  const neighbours: string[] =
    !view ? [] : object.kind === 'node'
      ? getAdjacentNodes(view, object.id).map((n: GraphNode) => n.name || n.id)
      : (() => {
          const { tail, head } = getEndpoints(view, object as GraphEdge);
          return [tail ? `from ${tail.name || tail.id}` : '', head ? `to ${head.name || head.id}` : ''].filter(Boolean);
        })();

  const shown = object.data.filter((entry) => config.dataEntryIds.includes(entry.id));

  return (
    <article className="hg-info__card">
      <h3 className="hg-info__title">{show('name') ? object.name || '(unnamed)' : object.kind === 'node' ? 'Node' : 'Edge'}</h3>
      <dl className="hg-info__list">
        {show('id') && <Row label="Id"><code>{object.id}</code></Row>}
        {show('tags') && <Row label="Tags">{object.tags.length > 0 ? object.tags.join(', ') : <span className="hg-hint">none</span>}</Row>}
        {show('position') && <Row label="Position">{Math.round(object.position.x)}, {Math.round(object.position.y)}</Row>}
        {show('subgraph') && (
          <Row label="Subgraph">
            {subgraph ? <Button onClick={() => enterSubgraph(ref)}>Open “{subgraph.name}”</Button> : <span className="hg-hint">none</span>}
          </Row>
        )}
        {show('adjacency') && <Row label={object.kind === 'node' ? 'Connected to' : 'Connects'}>{neighbours.length > 0 ? neighbours.join(', ') : <span className="hg-hint">nothing</span>}</Row>}
        {show('data') &&
          shown.map((entry) => (
            <Row key={entry.id} label={entry.name}>
              {entry.kind === 'raw' || entry.kind === 'input' ? text(entry.value) : entry.kind === 'keyValue' ? (
                <ul className="hg-info__pairs">
                  {Object.entries(entry.pairs).map(([k, v]) => <li key={k}><strong>{k}</strong>: {text(v)}</li>)}
                </ul>
              ) : (
                <span className="hg-hint">{entry.kind}</span>
              )}
            </Row>
          ))}
      </dl>
      {object.buttons.some((b) => b.visibleIn !== 'edit') && (
        <div className="hg-row">
          {object.buttons.filter((b) => b.visibleIn !== 'edit').map((b) => (
            <Button key={b.id} onClick={() => (b.command ? runButtonCommand(b.command, object.id) : dispatchTrigger(createUserEvent(buttonEventName(b.id), currentViewIdNow(), ref)))}>{b.label || 'Button'}</Button>
          ))}
        </div>
      )}
    </article>
  );
}

/**
 * Read-only info for what was clicked in view mode. It shows ONLY what the author allowed in edit
 * mode (the object's own list, else the project default): id, name, tags, position, connections,
 * the chosen data entries, an "Open" button for a subgraph, and the object's buttons.
 */
export function ViewInfoPanel() {
  const { nodes, edges } = useSelectedObjects();
  const defaults = useActiveProject().settings.infoPanelDefaults;
  const objects: GraphObject[] = [...nodes, ...edges];

  if (objects.length === 0) return <p className="hg-empty">Click a node or edge to see its info.</p>;
  return (
    <div className="hg-info">
      {objects.map((object) => (
        <Card key={object.id} object={object} config={object.info ?? defaults[object.kind]} />
      ))}
    </div>
  );
}
