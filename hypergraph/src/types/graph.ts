import type { Id, Size2, Vec2 } from './common';
import type { Paint, NodeShape, PartialEdgeAppearance, PartialNodeAppearance, TextStyle } from './appearance';
import type { DataEntry } from './data';
import type { Viewport } from './viewport';

/* ---------------------------------------------------------------- buttons */

/** A clickable control attached to a node/edge (visible in view mode). Emits a "button" trigger. */
export interface ButtonConfig {
  id: Id;
  label: string;
  shape: NodeShape;
  size: Size2;
  /** Offset from the owning object's position, world units. */
  offset: Vec2;
  fill: Paint;
  textStyle: TextStyle;
  visibleIn: 'view' | 'edit' | 'both';
  /** A built-in action the editor runs itself (no script, works in both modes). See store/buttonCommands.ts. */
  command?: ButtonCommand;
}

export type ButtonCommand = 'code' | 'notes' | 'deps' | 'depsDeep' | 'goto';

/* ------------------------------------------------------------- info panel */

export type InfoFieldKey = 'id' | 'name' | 'tags' | 'subgraph' | 'position' | 'adjacency' | 'data';

/** Which metadata the view-mode info panel shows for an object. */
export interface InfoPanelConfig {
  fields: InfoFieldKey[];
  /** Data entries (by id) that may be shown when 'data' is included. */
  dataEntryIds: Id[];
}

/* ---------------------------------------------------------------- portals */

/**
 * A portal is an automatic node inside a SUBGRAPH view that stands for something connected to
 * the object that owns the subgraph (the "supergraph" side). Portals are created, renamed and
 * removed by core/model/portals.ts; users cannot delete them.
 *
 *  Owner is a NODE N (the subgraph is "inside" N):
 *    - 'outgoing': one portal per edge leaving N  (represents = that edge's id)
 *    - 'incoming': one portal per edge entering N (represents = that edge's id)
 *  Owner is an EDGE E (the subgraph is "inside" E):
 *    - 'edgeTail': the node E starts at           (represents = E.tail)
 *    - 'edgeHead': the node E ends at             (represents = E.head)
 */
export type PortalRole = 'edgeTail' | 'edgeHead' | 'outgoing' | 'incoming';

export interface PortalInfo {
  role: PortalRole;
  /** Id of the supergraph object this portal stands for (an edge for outgoing/incoming, a node for edgeTail/edgeHead). */
  represents: Id;
}

/* ----------------------------------------------------------- shared shape */

export interface GraphObjectBase {
  id: Id;
  name: string;
  tags: string[];
  /**
   * Id of another GraphView that opens when navigating into this object.
   * A view is the subgraph of AT MOST ONE object (1:1), so portals have an unambiguous owner.
   */
  subgraph: Id | null;
  /**
   * Node: its center on the plane.
   * Edge: the position of its badge (label/image shape). Only authoritative when
   * `badgePlacement === 'manual'`; otherwise the renderer derives it from the route.
   */
  position: Vec2;
  data: DataEntry[];
  buttons: ButtonConfig[];
  /** null => use ProjectSettings.infoPanelDefaults. */
  info: InfoPanelConfig | null;
  locked: boolean;
  hidden: boolean;
}

/* ------------------------------------------------------------------- node */

export interface GraphNode extends GraphObjectBase {
  kind: 'node';
  /** Non-null for automatic portal nodes (see PortalInfo). Portal nodes cannot be deleted. */
  portal: PortalInfo | null;
  /** Explicit overrides only (sparse). Resolve with core/appearance/resolve.ts before drawing. */
  appearance: PartialNodeAppearance;
}

/* ------------------------------------------------------------------- edge */

export type PathSegment =
  | { kind: 'line'; to: Vec2 }
  | { kind: 'bezier'; c1: Vec2; c2: Vec2; to: Vec2 };

/**
 * Route of an edge between its tail node and its head node (world coordinates).
 *  - straight:  direct line; clickable area = line + appearance.hitPadding
 *  - bezier:    one cubic curve with two control points
 *  - piecewise: ordered waypoints; each segment is a line or a bezier
 */
export type EdgeGeometry =
  | { kind: 'straight' }
  | { kind: 'bezier'; c1: Vec2; c2: Vec2 }
  | { kind: 'piecewise'; segments: PathSegment[] };

/**
 * A directed edge from ONE node to ONE node. Several edges may connect the same pair of nodes
 * (or the same node to itself); each has its own id, data and appearance.
 */
export interface GraphEdge extends GraphObjectBase {
  kind: 'edge';
  /** Node the edge starts at. */
  tail: Id;
  /** Node the edge ends at. */
  head: Id;
  geometry: EdgeGeometry;
  /** 'auto': badge position derives from the route + appearance.badgeAnchor. 'manual': `position` is authoritative. */
  badgePlacement: 'auto' | 'manual';
  /** Explicit overrides only (sparse). Resolve with core/appearance/resolve.ts before drawing. */
  appearance: PartialEdgeAppearance;
}

export type GraphObject = GraphNode | GraphEdge;

/* ------------------------------------------------------------- graph view */

export interface GraphView {
  id: Id;
  name: string;
  description?: string;
  nodes: Record<Id, GraphNode>;
  edges: Record<Id, GraphEdge>;
  /** Draw order, back to front, containing node AND edge ids. */
  zOrder: Id[];
  initialViewport: Viewport;
  /** Generated views (codebase graphs) show their own outside references, so they get no automatic portal nodes. */
  noPortals?: boolean;
}
