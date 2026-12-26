import type { EdgeGeometry, GraphEdge, GraphView, Vec2 } from '../../../types';
import { straightToBezier } from '../../../core/geometry/handles';
import { updateEdge } from '../../../core/model/mutations';
import { currentViewIdNow } from '../../../store/navigationController';
import { useCurrentView } from '../../../store/selectors';
import { Button } from '../../common/Button';
import { Field } from '../../common/Field';
import { Select } from '../../common/Select';
import type { Edit } from '../useEdit';

interface GeometryEditorProps {
  edges: GraphEdge[];
  edit: Edit;
}

type Kind = EdgeGeometry['kind'];

const centerOf = (view: GraphView, id: string): Vec2 | null => {
  const node = Object.hasOwn(view.nodes, id) ? view.nodes[id] : undefined;
  return node ? node.position : null;
};

const middle = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The point halfway along an existing curve, so a waypoint keeps the shape roughly where it was. */
function cubicMiddle(p0: Vec2, c1: Vec2, c2: Vec2, p1: Vec2): Vec2 {
  return {
    x: (p0.x + 3 * c1.x + 3 * c2.x + p1.x) / 8,
    y: (p0.y + 3 * c1.y + 3 * c2.y + p1.y) / 8,
  };
}

/** The route as a new kind of geometry, keeping the current shape as far as the kinds allow. */
function convert(edge: GraphEdge, view: GraphView, kind: Kind): EdgeGeometry {
  const from = centerOf(view, edge.tail) ?? edge.position;
  const to = centerOf(view, edge.head) ?? edge.position;
  const self = edge.tail === edge.head;
  const current = edge.geometry;
  if (current.kind === kind) return current;
  if (kind === 'straight') return { kind: 'straight' };
  if (kind === 'bezier') {
    if (current.kind === 'piecewise') {
      const first = current.segments[0];
      if (first?.kind === 'bezier') return { kind: 'bezier', c1: first.c1, c2: first.c2 };
    }
    // A self-loop has no straight line to start from: lift the curve into a teardrop above the node.
    if (self) return { kind: 'bezier', c1: { x: from.x - 60, y: from.y - 90 }, c2: { x: from.x + 60, y: from.y - 90 } };
    return { kind: 'bezier', ...straightToBezier(from, to) };
  }
  // piecewise: one waypoint where the route currently passes through, so it can be dragged out.
  if (current.kind === 'bezier') return { kind: 'piecewise', segments: [{ kind: 'line', to: cubicMiddle(from, current.c1, current.c2, to) }] };
  return { kind: 'piecewise', segments: [{ kind: 'line', to: self ? { x: from.x, y: from.y - 80 } : middle(from, to) }] };
}

/** A new waypoint between the last one and the head node. */
function addWaypoint(edge: GraphEdge, view: GraphView): EdgeGeometry {
  if (edge.geometry.kind !== 'piecewise') return edge.geometry;
  const head = centerOf(view, edge.head) ?? edge.position;
  const last = edge.geometry.segments.at(-1)?.to ?? centerOf(view, edge.tail) ?? edge.position;
  return { kind: 'piecewise', segments: [...edge.geometry.segments, { kind: 'line', to: middle(last, head) }] };
}

const KINDS: Array<{ value: Kind; label: string }> = [
  { value: 'straight', label: 'Straight' },
  { value: 'bezier', label: 'Curve (bezier)' },
  { value: 'piecewise', label: 'Waypoints' },
];

/**
 * Edge route type: straight / bezier / piecewise, converting while keeping the shape where it can,
 * plus waypoint buttons. Dragging the handles themselves is done on the canvas with the select tool.
 */
export function GeometryEditor({ edges, edit }: GeometryEditorProps) {
  const view = useCurrentView();
  const first = edges[0];
  if (!view || !first) return null;
  const kinds = new Set(edges.map((e) => e.geometry.kind));
  const kind: Kind = kinds.size === 1 ? first.geometry.kind : 'straight';
  const mixed = kinds.size > 1;

  const change = (label: string, geometryOf: (edge: GraphEdge, view: GraphView) => EdgeGeometry): void =>
    edit.run(label, (draft) => {
      const viewId = currentViewIdNow();
      const target = draft.views[viewId];
      for (const edge of edges) {
        const live = target?.edges[edge.id];
        if (live && target) updateEdge(draft, viewId, edge.id, { geometry: geometryOf(live as GraphEdge, target as GraphView) });
      }
    });

  const segments = first.geometry.kind === 'piecewise' ? first.geometry.segments : [];
  return (
    <>
      <Field label="Route" mixed={mixed}>
        <Select value={kind} options={KINDS} onChange={(next) => change('Change edge route', (edge, v) => convert(edge, v, next))} />
      </Field>
      {kind === 'piecewise' && !mixed && (
        <Field label="Waypoints" group>
          <span className="hg-row hg-row--nowrap">
            <Button onClick={() => change('Add waypoint', addWaypoint)}>Add ({segments.length})</Button>
            <Button
              disabled={segments.length === 0}
              onClick={() => change('Remove waypoint', (edge) => (edge.geometry.kind === 'piecewise' ? { kind: 'piecewise', segments: edge.geometry.segments.slice(0, -1) } : edge.geometry))}
            >
              Remove last
            </Button>
          </span>
        </Field>
      )}
      {kind !== 'straight' && <p className="hg-hint">Drag the round handles on the canvas to reshape the route.</p>}
      <p className="hg-hint">On the canvas, Alt+click an edge to add a waypoint there; Alt+click or double-click a waypoint to remove it.</p>
    </>
  );
}
